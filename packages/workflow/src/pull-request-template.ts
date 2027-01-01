import type { Language } from './model.ts';

/** Platzhalter der Vorlage für Features. Alle müssen vorkommen, sonst fehlte dem PR ein Abschnitt. */
export const FEATURE_PLACEHOLDERS = ['beschreibung', 'schritte', 'screenshots', 'kritisch', 'pruefen', 'annahmen', 'sys42', 'nachweise'] as const;
export type FeatureSections = Record<(typeof FEATURE_PLACEHOLDERS)[number], string>;

export function templatePath(type: 'feature' | 'bug' | 'chore', language: Language): string {
  return `.github/PULL_REQUEST_TEMPLATE/${type}${language === 'de' ? '' : `.${language}`}.md`;
}

const COMMENT = /<!--\s*(?:factory:(\w+))?[\s\S]*?-->/g;

/** Die Platzhalter einer Vorlage in ihrer Reihenfolge. */
export function placeholders(template: string): string[] {
  return [...template.matchAll(COMMENT)].flatMap((match) => match[1] ?? []);
}

/** Warum die Vorlage für Features nicht nutzbar ist. Leer heißt: in Ordnung. */
export function templateProblems(template: string): string[] {
  const found = placeholders(template);
  return [
    ...FEATURE_PLACEHOLDERS.filter((name) => !found.includes(name)).map((name) => `Der Platzhalter „factory:${name}“ fehlt.`),
    ...[...new Set(found)].filter((name) => !(FEATURE_PLACEHOLDERS as readonly string[]).includes(name)).map((name) => `Der Platzhalter „factory:${name}“ ist unbekannt.`),
  ];
}

/** Ein Durchgang über die Vorlage: Platzhalter in eingesetzten Texten bleiben wirkungslos. Andere Kommentare sind Hinweise und entfallen. */
export function fillTemplate(template: string, sections: FeatureSections): string {
  return `${template.replaceAll('\r\n', '\n').replace(COMMENT, (_comment, name?: string) => (name ? sections[name as keyof FeatureSections].trim() : '')).trim()}\n`;
}
