import { z } from 'zod';
import type { Ticket } from './model.ts';
import { SECURITY_HEADINGS, sections, withSections } from './story.ts';

/** Was der Security-Experte beim Ausarbeiten einer User Story liefert. Die Abschnitte setzt das Dashboard daraus zusammen. */
const part = z.string().trim().min(1).max(4000);
export const securitySchema = z.object({ abuse1: part, abuse2: part, actors: part, assets: part, boundaries: part, threats: part });
export type SecurityParts = z.infer<typeof securitySchema>;

const LABELS = ['Akteure', 'Schutzgüter', 'Vertrauensgrenzen', 'Threats und Maßnahmen'] as const;

/** Setzt genau zwei Abuse Stories und das Threat Model ein. Überschriften im Text des Experten würden weitere Abschnitte öffnen. */
export function withSecurity(body: string, parts: SecurityParts): string {
  const plain = (text: string) => text.trim().replace(/^\s{0,3}#{1,6}\s+/gm, '');
  const model = [parts.actors, parts.assets, parts.boundaries, parts.threats].map((text, index) => `${LABELS[index]}: ${plain(text)}`).join('\n');
  return withSections(body, new Map([['Abuse Story 1', plain(parts.abuse1)], ['Abuse Story 2', plain(parts.abuse2)], ['Threat Model', model]]));
}

/** Übernimmt die Security-Abschnitte von `from`. Fehlen sie dort, fehlen sie danach auch in `body`. */
export function keepSecurity(body: string, from: string): string {
  const known = sections(from);
  return withSections(body, new Map(SECURITY_HEADINGS.map((heading) => [heading, known.get(heading) || null])));
}

/** Braucht die User Story den Security-Experten? Ja, wenn etwas fehlt oder sich ändert, was sie tut. */
export function needsSecurity(before: Pick<Ticket, 'body'> | null, after: string): boolean {
  if (!before || SECURITY_HEADINGS.some((heading) => !sections(before.body).get(heading))) return true;
  const [old, next] = [sections(before.body), sections(after)];
  return ['User Story', 'Akzeptanzkriterien (Gherkin)'].some((heading) => old.get(heading) !== next.get(heading));
}
