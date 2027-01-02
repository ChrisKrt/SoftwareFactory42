import type { Language } from './model.ts';

/** Platzhalter der Vorlage für Features. Alle müssen vorkommen, sonst fehlte dem PR ein Abschnitt. */
export const FEATURE_PLACEHOLDERS = ['beschreibung', 'schritte', 'screenshots', 'kritisch', 'pruefen', 'annahmen', 'sys42', 'nachweise'] as const;
/** Die Vorlage für Bugs nennt zusätzlich, was verletzt ist. */
export const BUG_PLACEHOLDERS = [...FEATURE_PLACEHOLDERS, 'kriterium'] as const;
/** Die Vorlage für Chores hat keine Bilder: Ein Chore ändert nichts Sichtbares. */
export const CHORE_PLACEHOLDERS = FEATURE_PLACEHOLDERS.filter((name) => name !== 'screenshots');
export type FeatureSections = Record<(typeof FEATURE_PLACEHOLDERS)[number], string> & { kriterium?: string };

export function templatePath(type: 'feature' | 'bug' | 'chore', language: Language): string {
  return `.github/PULL_REQUEST_TEMPLATE/${type}${language === 'de' ? '' : `.${language}`}.md`;
}

const COMMENT = /<!--\s*(?:factory:(\w+))?[\s\S]*?-->/g;

/** Die Platzhalter einer Vorlage in ihrer Reihenfolge. */
export function placeholders(template: string): string[] {
  return [...template.matchAll(COMMENT)].flatMap((match) => match[1] ?? []);
}

const PLACEHOLDERS = { feature: FEATURE_PLACEHOLDERS, bug: BUG_PLACEHOLDERS, chore: CHORE_PLACEHOLDERS };

/** Warum die Vorlage nicht nutzbar ist. Leer heißt: in Ordnung. */
export function templateProblems(template: string, type: keyof typeof PLACEHOLDERS = 'feature'): string[] {
  const found = placeholders(template);
  const required: readonly string[] = PLACEHOLDERS[type];
  return [
    ...required.filter((name) => !found.includes(name)).map((name) => `Der Platzhalter „factory:${name}“ fehlt.`),
    ...[...new Set(found)].filter((name) => !required.includes(name)).map((name) => `Der Platzhalter „factory:${name}“ ist unbekannt.`),
  ];
}

/** Ein Durchgang über die Vorlage: Platzhalter in eingesetzten Texten bleiben wirkungslos. Andere Kommentare sind Hinweise und entfallen. */
export function fillTemplate(template: string, sections: FeatureSections): string {
  return `${template.replaceAll('\r\n', '\n').replace(COMMENT, (_comment, name?: string) => (name ? (sections[name as keyof FeatureSections] ?? '').trim() : '')).trim()}\n`;
}
