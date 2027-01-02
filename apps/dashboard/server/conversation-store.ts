import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ContextRef, ConversationMessage, ConversationState, IssueType, Proposal, TicketRef, View } from '@factory/workflow';
import { z } from 'zod';

// Prüft nur, ob die Datei ein Gespräch ist. Geschrieben hat sie das Dashboard selbst.
const base = { id: z.uuid(), startedAt: z.string(), messages: z.array(z.looseObject({})) };
const current = z.object({ version: z.literal(2), state: z.looseObject({ ...base, status: z.enum(['antwortet', 'bereit']), title: z.string(), view: z.looseObject({ kind: z.string() }) }) });
/** Bis zu den Agenten je Ansicht: getrennt nach Refinement und Diskussion, mit Notiz als Ergebnis. */
const first = z.object({ version: z.literal(1), state: z.looseObject({ ...base, status: z.enum(['antwortet', 'bereit', 'beendet']), topic: z.looseObject({ kind: z.enum(['refinement', 'diskussion']), title: z.string() }) }) });

interface FirstState extends Omit<ConversationState, 'view' | 'title' | 'status' | 'messages'> {
  status: 'antwortet' | 'bereit' | 'beendet';
  topic: { kind: 'refinement'; ticket: number; title: string } | { kind: 'diskussion'; title: string };
  note?: { title: string; markdown: string } | null;
  ticket?: TicketRef | null;
  messages: (Omit<ConversationMessage, 'agent' | 'proposals' | 'notices'> & {
    changes?: { number: number; url: string; type: IssueType; kind: 'erstellt' | 'geändert'; before: { title: string; body: string } | null; after: { title: string; body: string }; reason: string }[];
  })[];
}

const viewOf = (ref: ContextRef | undefined): View => (!ref ? { kind: 'sonst' } : ref.kind === 'seite' ? { kind: 'seite', id: ref.id } : { kind: ref.kind, number: ref.number });

/** Übernimmt ein Gespräch aus der ersten Fassung. Seine Änderungen sind schon geschrieben, eine offene Notiz wird ein Ticketentwurf. */
function upgrade({ topic, note, ticket, messages, status, ...rest }: FirstState): ConversationState {
  const settled = { id: '', problem: null, reason: '', experts: [] };
  const upgraded = messages.map(({ changes = [], ...message }): ConversationMessage => ({
    ...message, agent: null, notices: [],
    proposals: changes.map(({ number, url, type, kind, before, after, reason }): Proposal => ({
      ...settled, id: randomUUID(), state: 'übernommen', reason, result: { number, url },
      ...(kind === 'geändert' && before ? { kind: 'ändern', number, type, before, after } : { kind: 'anlegen', type, parent: null, after }),
    })),
  }));
  if (note) {
    upgraded.findLast((message) => message.from === 'ki')?.proposals.push({
      ...settled, id: randomUUID(), kind: 'entwurf', state: ticket ? 'übernommen' : 'offen', result: ticket ?? null, after: { title: note.title, body: note.markdown },
    });
  }
  return {
    ...rest, title: topic.title, status: status === 'beendet' ? 'bereit' : status, messages: upgraded,
    view: topic.kind === 'refinement' ? { kind: 'ticket', number: topic.ticket } : viewOf(messages[0]?.context[0]),
  };
}

/** Gespräche als Dateien im Benutzerordner, eine je Gespräch. */
export class ConversationStore {
  readonly #folder: string;
  #writing: Promise<void> = Promise.resolve();

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** Älteste zuerst. Eine unlesbare Datei bleibt liegen und hält den Start nicht auf. */
  async load(): Promise<ConversationState[]> {
    const names = await readdir(this.#folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const found: ConversationState[] = [];
    for (const name of names.filter((entry) => entry.endsWith('.json'))) {
      try {
        const stored = z.union([current, first]).parse(JSON.parse(await readFile(join(this.#folder, name), 'utf8')));
        found.push(stored.version === 1 ? upgrade(stored.state as unknown as FirstState) : stored.state as unknown as ConversationState);
      } catch {
        console.warn(`Das gespeicherte Gespräch ${join(this.#folder, name)} ist nicht lesbar und wird übersprungen.`);
      }
    }
    return found.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  /** Schreibt der Reihe nach und ersetzt die Datei erst, wenn die neue vollständig ist. */
  save(state: ConversationState): void {
    const file = join(this.#folder, `${state.id}.json`);
    this.#writing = this.#writing.then(async () => {
      await mkdir(this.#folder, { recursive: true });
      await writeFile(`${file}.neu`, JSON.stringify({ version: 2, state }), { mode: 0o600 });
      await rename(`${file}.neu`, file);
    }).catch((error: unknown) => console.error(`Das Gespräch ließ sich nicht speichern: ${error instanceof Error ? error.message : String(error)}`));
  }

  flush(): Promise<void> {
    return this.#writing;
  }
}
