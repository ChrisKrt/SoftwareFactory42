import { data } from '@factory/workflow';
import type { LookupTool, Ticket } from '@factory/workflow';
import { z } from 'zod';
import type { Backlog } from './backlog.ts';
import type { PullRequests } from './pull-requests.ts';

/** Grenzen je Antwort der KI. Jede Abfrage kostet Kontingent bei GitHub und beim Modell. */
const MAX_CALLS = 20;
const MAX_TEXT = 60_000;
const MAX_TOTAL = 300_000;
const MAX_HITS = 30;

const byNumber = z.object({ number: z.number().int().positive() });
const byText = z.object({ query: z.string().trim().min(2).max(200) });
const numberInput = { type: 'object', properties: { number: { type: 'integer', description: 'Nummer ohne #' } }, required: ['number'], additionalProperties: false };

const missing = (error: unknown) => /404|gibt es nicht|fehlt\.$/i.test(error instanceof Error ? error.message : String(error));
const state = (ticket: Ticket) => `${ticket.type ?? 'ohne Typ'}, ${ticket.open ? ticket.status ?? 'ohne Status' : 'geschlossen'}`;

/**
 * Lesende Abfragen für den Chat. Das Dashboard führt sie aus und kennt nur das eingerichtete Repository,
 * der Agent nennt nur Nummer oder Suchtext. Welche Namen erlaubt sind, steht in factory.rego.
 */
export function lookupTools(backlog: Backlog, pulls: PullRequests): LookupTool[] {
  let calls = 0;
  let total = 0;
  const limited = (run: (input: unknown) => Promise<string>) => async (input: unknown): Promise<string> => {
    if (++calls > MAX_CALLS || total >= MAX_TOTAL) return 'Für diese Antwort ist das Nachschlagen ausgeschöpft. Antworte mit dem, was du hast, und sage, was offen bleibt.';
    const text = await run(input);
    const room = Math.min(MAX_TEXT, MAX_TOTAL - total);
    total += Math.min(text.length, room);
    return data('github', text.length > room ? `${text.slice(0, room)}\n[gekürzt]` : text);
  };
  return [
    {
      name: 'github_search',
      description: 'Sucht in Titel und Text aller Tickets sowie in Titel und Branch der offenen und zuletzt geschlossenen Pull Requests dieses Repositories. Mehrere Wörter: Die besten Treffer stehen oben.',
      parameters: { type: 'object', properties: { query: { type: 'string', description: 'Ein oder mehrere Wörter' } }, required: ['query'], additionalProperties: false },
      run: limited(async (input) => {
        const { query } = byText.parse(input);
        const words = [...new Set(query.toLowerCase().split(/\s+/))];
        const [tickets, requests] = await Promise.all([backlog.list(), pulls.list()]);
        const score = (title: string, rest: string) => words.reduce((sum, word) => sum + (title.toLowerCase().includes(word) ? 3 : rest.toLowerCase().includes(word) ? 1 : 0), 0);
        const hits = [
          ...tickets.map((ticket) => ({ score: score(ticket.title, ticket.body), line: `Ticket #${ticket.number} (${state(ticket)}) ${ticket.title}` })),
          ...requests.map((pull) => ({ score: score(pull.title, pull.branch), line: `Pull Request #${pull.number} (${pull.state}) ${pull.title}` })),
        ].filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score);
        return hits.length ? [...hits.slice(0, MAX_HITS).map((hit) => hit.line), ...(hits.length > MAX_HITS ? [`${hits.length - MAX_HITS} weitere Treffer`] : [])].join('\n') : 'Keine Treffer.';
      }),
    },
    {
      name: 'github_ticket',
      description: 'Liest ein Ticket dieses Repositories mit seinem aktuellen Inhalt.',
      parameters: numberInput,
      run: limited(async (input) => {
        const { number } = byNumber.parse(input);
        const tickets = await backlog.list();
        const ticket = tickets.find((entry) => entry.number === number);
        if (ticket) {
          const children = tickets.filter((entry) => entry.parent === number);
          return `#${number} (${state(ticket)}) ${ticket.title}${ticket.parent ? `\nFeature: #${ticket.parent}` : ''}${children.length ? `\nUntergeordnet: ${children.map((entry) => `#${entry.number} (${state(entry)}) ${entry.title}`).join('; ')}` : ''}\n\n${ticket.body}`;
        }
        if ((await pulls.list()).some((pull) => pull.number === number)) return `#${number} ist ein Pull Request. Lies ihn mit github_pull_request.`;
        try {
          // Tasks und Ältere fehlen in den Listen.
          const other = await backlog.get(number);
          return `#${number} (Task oder anderes Issue, ${other.open ? 'offen' : 'geschlossen'}) ${other.title}\n\n${other.body}`;
        } catch (error) {
          if (missing(error)) return `Ein Ticket #${number} gibt es nicht.`;
          throw error;
        }
      }),
    },
    {
      name: 'github_pull_request',
      description: 'Liest einen Pull Request dieses Repositories mit Beschreibung, Commits, Checks, Kommentaren und aktuellem Diff.',
      parameters: numberInput,
      run: limited(async (input) => {
        const { number } = byNumber.parse(input);
        try {
          const found = await pulls.context(number, undefined, null);
          return found.kind === 'pull-request' ? `${found.description}\n\nDiff:\n${found.diff}` : '';
        } catch (error) {
          if (missing(error)) return `Einen Pull Request #${number} gibt es nicht.`;
          throw error;
        }
      }),
    },
  ];
}
