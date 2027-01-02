import type { Criterion, Ticket } from './model.ts';
import { qualityScenariosIn, scenariosIn } from './spec-changes.ts';

/** Überschrift aus .github/ISSUE_TEMPLATE/bug.yml. */
export const VIOLATED_HEADING = 'Verletzt: User Story oder Qualitätsanforderung';

/** Worauf ein Bug verweisen kann. */
export interface Violable {
  stories: ReadonlySet<number>;
  /** IDs der Seiten `QR-*` in der Spezifikation. */
  qualities: ReadonlySet<string>;
}

/** Überschriften aus .github/ISSUE_TEMPLATE/user-story.yml. */
const HEADINGS = {
  persona: 'Persona / Rolle',
  story: 'User Story',
  criteria: 'Akzeptanzkriterien (Gherkin)',
  abuse1: 'Abuse Story 1',
  abuse2: 'Abuse Story 2',
  threats: 'Threat Model',
  security: 'Sicherheitsakzeptanzkriterien (optional)',
} as const;

export function sections(body: string): Map<string, string> {
  const result = new Map<string, string[]>();
  let current: string[] | null = null;
  let fenced = false;
  for (const line of body.replaceAll('\r\n', '\n').split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^###\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = [];
      result.set(heading[1]!, current);
    } else {
      current?.push(line);
    }
  }
  return new Map([...result].map(([title, lines]) => {
    const text = lines.join('\n').trim();
    return [title, text === '_No response_' ? '' : text];
  }));
}

/** Abschnitte, die der Security-Experte schreibt. */
export const SECURITY_HEADINGS = [HEADINGS.abuse1, HEADINGS.abuse2, HEADINGS.threats] as const;

/** Ersetzt ganze Abschnitte, `null` entfernt sie. Fehlende kommen in der Reihenfolge des Formulars dazu, alles andere bleibt unverändert. */
export function withSections(body: string, changes: ReadonlyMap<string, string | null>): string {
  const order = [HEADINGS.persona, HEADINGS.story, 'Verknüpfte Anforderungen der Spezifikation', HEADINGS.criteria, HEADINGS.abuse1, HEADINGS.abuse2, HEADINGS.threats, HEADINGS.security] as string[];
  const parts: { heading: string | null; text: string }[] = [{ heading: null, text: '' }];
  let fenced = false;
  for (const line of body.replaceAll('\r\n', '\n').split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^###\s+(.+?)\s*$/.exec(line);
    if (heading) parts.push({ heading: heading[1]!, text: '' });
    else parts.at(-1)!.text += `${line}\n`;
  }
  for (const [heading, text] of changes) {
    const at = parts.findIndex((part) => part.heading === heading);
    // Steht ein Abschnitt doppelt da, gilt danach nur noch der erste.
    for (let index = parts.length - 1; index > at && at >= 0; index--) if (parts[index]!.heading === heading) parts.splice(index, 1);
    if (text === null) { if (at >= 0) parts.splice(at, 1); continue; }
    const next = { heading, text: `\n${text}\n\n` };
    if (at >= 0) parts[at] = next;
    else {
      const before = parts.findLastIndex((part) => part.heading !== null && order.includes(part.heading) && order.indexOf(part.heading) < order.indexOf(heading));
      parts.splice(before >= 0 ? before + 1 : parts.length, 0, next);
    }
  }
  return parts.map(({ heading, text }) => (heading === null ? text.trim() : `### ${heading}\n\n${text.trim()}`)).filter(Boolean).join('\n\n');
}

export function criteriaOf(ticket: Pick<Ticket, 'number' | 'body'>): Criterion[] {
  const parts = sections(ticket.body);
  const text = `${parts.get(HEADINGS.criteria) ?? ''}\n${parts.get(HEADINGS.security) ?? ''}`;
  return scenariosIn(text).map((scenario, index) => ({
    id: `#${ticket.number}-AK${index + 1}`,
    story: ticket.number,
    ...scenario,
  }));
}

/** Aktionen eines Szenarios: jedes When und jedes And, But oder * direkt danach (DT-008). */
function actionsIn(gherkin: string): number {
  let count = 0;
  let afterWhen = false;
  for (const line of gherkin.split('\n')) {
    if (/^(?:When|Wenn)\s/i.test(line)) afterWhen = true;
    else if (/^(?:Given|Angenommen|Gegeben|Then|Dann)\s/i.test(line)) afterWhen = false;
    else if (!/^(?:And|But|Und|Aber|\*)\s/i.test(line)) continue;
    if (afterWhen) count += 1;
  }
  return count;
}

/** Was einer Story zu `Ready` fehlt. Leer heißt: vollständig refinert und testbar formuliert. */
export function readiness(ticket: Pick<Ticket, 'number' | 'body'>): string[] {
  const parts = sections(ticket.body);
  const missing: string[] = [];
  for (const heading of [HEADINGS.persona, HEADINGS.story, HEADINGS.abuse1, HEADINGS.abuse2, HEADINGS.threats]) {
    if (!parts.get(heading)) missing.push(`Abschnitt „${heading}“ fehlt`);
  }
  const criteria = criteriaOf(ticket);
  if (criteria.length === 0) missing.push('Kein Akzeptanzkriterium als Gherkin-Szenario');
  for (const criterion of criteria) {
    const has = (pattern: RegExp) => pattern.test(criterion.gherkin);
    if (!criterion.title) missing.push(`${criterion.id} hat keinen Titel`);
    if (!has(/^(When|Wenn)\s/im) || !has(/^(Then|Dann)\s/im)) missing.push(`${criterion.id} braucht When und Then`);
    const actions = actionsIn(criterion.gherkin);
    if (actions > 1) missing.push(`${criterion.id} hat ${actions} When, erlaubt ist genau eines (And und But danach zählen mit)`);
  }
  return missing;
}

/** Worauf der Bug verweist, ob es das gibt oder nicht. */
export function violatedBy(ticket: Pick<Ticket, 'body'>): { stories: number[]; qualities: string[] } {
  const text = sections(ticket.body).get(VIOLATED_HEADING) ?? '';
  return {
    stories: [...new Set([...text.matchAll(/(?:#|\/issues\/)(\d+)\b/g)].map((match) => Number(match[1])))],
    qualities: [...new Set(text.match(/\bQR-\d{3}\b/g) ?? [])],
  };
}

/**
 * Die Maßstäbe eines Bugs: die Kriterien der verletzten Stories und die Szenarien der verletzten Qualitätsanforderungen.
 * Alle zählen zum Bug, denn er wird der Commit.
 */
export function bugCriteria(bug: number, stories: readonly Pick<Ticket, 'number' | 'body'>[], pages: readonly { id: string; markdown: string }[]): Criterion[] {
  return [
    ...stories.flatMap(criteriaOf).map((criterion) => ({ ...criterion, story: bug })),
    ...pages.flatMap(({ id, markdown }) => qualityScenariosIn(markdown).map((scenario, index) => ({ id: `${id}-S${index + 1}`, story: bug, ...scenario }))),
  ];
}

/** Ein Bug verletzt eine User Story oder eine Qualitätsanforderung, sonst fehlt der Maßstab für die Korrektur (CC-002). */
function bugReadiness(ticket: Pick<Ticket, 'body'>, { stories, qualities }: Violable): string[] {
  const { stories: numbers, qualities: ids } = violatedBy(ticket);
  if (!numbers.length && !ids.length) return [`Abschnitt „${VIOLATED_HEADING}“ nennt weder eine User Story (#Nummer) noch eine Qualitätsanforderung (QR-…)`];
  return [
    ...numbers.filter((number) => !stories.has(number)).map((number) => `#${number} ist keine User Story`),
    ...ids.filter((id) => !qualities.has(id)).map((id) => `${id} gibt es in der Spezifikation nicht`),
  ];
}

/** Überschrift aus .github/ISSUE_TEMPLATE/chore.yml. */
export const VERIFICATION_HEADING = 'Automatisierte Verifikation';

/** Was einem Ticket zu `Ready` fehlt. Features haben keine Vorgaben. */
export function missingFor(ticket: Pick<Ticket, 'number' | 'body' | 'type'>, violable: Violable): string[] {
  if (ticket.type === 'User Story') return readiness(ticket);
  if (ticket.type === 'Chore') return sections(ticket.body).get(VERIFICATION_HEADING) ? [] : [`Abschnitt „${VERIFICATION_HEADING}“ fehlt`];
  return ticket.type === 'Bug' ? bugReadiness(ticket, violable) : [];
}

/** Verknüpfte IDs der Spezifikation wie `FR-003` oder `QR-001`. */
export function specReferences(body: string): string[] {
  return [...new Set(body.match(/\b(?:FR|QR|CON|CC|DR|BB|EIF|RS|SOL|DT|GOAL|ISS)-\d{3}\b/g) ?? [])];
}
