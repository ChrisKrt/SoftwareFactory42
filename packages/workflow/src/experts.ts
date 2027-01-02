/**
 * Experten der Factory. Der Experte bringt das Fachwissen, der Skill die Aufgabe:
 * So nutzen Ausarbeiten und Review dasselbe Wissen.
 */
export const EXPERT_IDS = ['security', 'test', 'fachlichkeit', 'architektur', 'betrieb', 'ux', 'spezifikation'] as const;
export type ExpertId = (typeof EXPERT_IDS)[number];

export interface Expert {
  title: string;
  knowledge: string;
}

export const EXPERTS: Readonly<Record<ExpertId, Expert>> = {
  security: {
    title: 'Security-Experte',
    knowledge: 'Du denkst wie ein Angreifer: Wer hat etwas davon, was kann er erreichen, und über welche Vertrauensgrenze kommt er? Eingaben von Menschen, Dateien, Tickets, Webseiten und KI-Ausgaben sind nicht vertrauenswürdig. Achte auf Injection einschließlich Prompt Injection, fehlende Berechtigungsprüfung, Zugangsdaten, Lieferkette, Ressourcenverbrauch und Preisgabe von Daten. Eine Maßnahme zählt nur, wenn sie technisch erzwungen ist.',
  },
  test: {
    title: 'Test-Experte',
    knowledge: 'Ein Test zählt, wenn er scheitert, sobald das Verhalten fehlt. Achte auf Randfälle, leere Mengen, Fehlerwege und Nebenläufigkeit. Prüfe beobachtbares Verhalten statt Interna. Zeitabhängige und sich gegenseitig beeinflussende Tests sind Mängel.',
  },
  fachlichkeit: {
    title: 'Experte für Fachlichkeit',
    knowledge: 'Maßstab sind Nutzen, Akzeptanzkriterien und die Begriffe der Spezifikation. Achte auf Lücken, Widersprüche, stillschweigende Annahmen und Arbeit, die niemand bestellt hat. Eine User Story beschreibt genau eine Interaktion.',
  },
  architektur: {
    title: 'Architektur-Experte',
    knowledge: 'Bevorzuge die einfachste Lösung, die zu den vorhandenen Bausteinen und Entscheidungen (DR-*) passt. Achte auf Abhängigkeiten, Kopplung, doppelte Zuständigkeiten, Verträge zwischen Bausteinen, Datenhaltung und Migration. Annahmen über Bibliotheken und Werkzeuge müssen belegt sein.',
  },
  betrieb: {
    title: 'Experte für Betrieb',
    knowledge: 'Alles, was ausfallen kann, fällt aus: Netz, Dateisystem, Prozesse, fremde Dienste. Achte auf Abbruch, Wiederholung, Aufräumen, Zeitgrenzen, Ressourcen und verständliche Fehlermeldungen.',
  },
  ux: {
    title: 'UX-Experte',
    knowledge: 'Die Person soll ohne Anleitung weiterkommen. Achte auf verständliche Texte, sichtbaren Zustand, Bedienung mit Tastatur und Screenreader nach WCAG 2.2 AA, Kontrast, schmale Fenster und die Regeln des Projekts.',
  },
  spezifikation: {
    title: 'Spezifikations-Experte',
    knowledge: 'Die Spezifikation unter sys42/spec ist die gemeinsame Wissensgrundlage. Achte auf eindeutige Begriffe, gültige Verweise, Widersprüche zwischen Seiten und Aussagen, die nicht mehr stimmen.',
  },
};

/** Aufgabe im Review. Gilt für jeden Experten gleich. */
export const REVIEW_SKILL = 'blocker: muss vor dem PR behoben werden. hinweis: darf eine Person begründet akzeptieren. belegt nur, wenn du es am Code zeigen kannst. Verwende für denselben Befund in jeder Runde denselben Titel. Nenne, was du geprüft und was du nicht geprüft hast.';
