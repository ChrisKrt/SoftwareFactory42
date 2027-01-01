import type { Criterion, Ticket } from './model.ts';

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

const SCENARIO = /^\s*(?:Scenario(?: Outline)?|Szenario(?:grundriss)?|Example|Beispiel):\s*(.*)$/i;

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

export function criteriaOf(ticket: Pick<Ticket, 'number' | 'body'>): Criterion[] {
  const parts = sections(ticket.body);
  const text = `${parts.get(HEADINGS.criteria) ?? ''}\n${parts.get(HEADINGS.security) ?? ''}`;
  const scenarios: { title: string; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) continue;
    const match = SCENARIO.exec(line);
    if (match) scenarios.push({ title: match[1]!.trim(), lines: [line.trim()] });
    else if (line.trim() && scenarios.length) scenarios.at(-1)!.lines.push(line.trim());
  }
  return scenarios.map((scenario, index) => ({
    id: `#${ticket.number}-AK${index + 1}`,
    story: ticket.number,
    title: scenario.title,
    gherkin: scenario.lines.join('\n'),
  }));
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
  }
  return missing;
}

/** Verknüpfte systems42-IDs wie `FR-003` oder `QR-001`. */
export function specReferences(body: string): string[] {
  return [...new Set(body.match(/\b(?:FR|QR|CON|CC|DR|BB|EIF|RS|SOL|DT|GOAL|ISS)-\d{3}\b/g) ?? [])];
}
