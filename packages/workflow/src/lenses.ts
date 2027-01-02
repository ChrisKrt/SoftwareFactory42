import type { ExpertId } from './experts.ts';

/** Die zwölf Review-Karten aus Abschnitt 7 des Konzepts. Security läuft immer zuletzt. */
export interface Lens {
  id: string;
  /** Wer mit seinem Fachwissen prüft. Ein Experte kann mehrere Linsen haben, jede ist eine eigene Prüfung. */
  expert: ExpertId;
  title: string;
  /** Für englische Pull Requests. */
  titleEn: string;
  focus: string;
}

export const LENSES: readonly Lens[] = [
  { id: 'verhalten', expert: 'fachlichkeit', title: 'Verhalten und Schnittstellen', titleEn: 'Behaviour and interfaces', focus: 'Verhalten, Schnittstellenverträge, fachliche Korrektheit' },
  { id: 'reichweite', expert: 'architektur', title: 'Reichweite und Aufrufer', titleEn: 'Reach and callers', focus: 'betroffene Aufrufer und Seiteneffekte außerhalb des Diffs' },
  { id: 'design', expert: 'architektur', title: 'Design und Komplexität', titleEn: 'Design and complexity', focus: 'Design, Code- und Design-Patterns, unnötige Komplexität' },
  { id: 'wiederverwendung', expert: 'architektur', title: 'Wiederverwendung', titleEn: 'Reuse', focus: 'Duplikate und vorhandener Code, der genutzt werden sollte' },
  { id: 'annahmen', expert: 'architektur', title: 'Externe Annahmen', titleEn: 'External assumptions', focus: 'Annahmen über Tools, Bibliotheken und Konfiguration' },
  { id: 'daten', expert: 'architektur', title: 'Daten und Zustand', titleEn: 'Data and state', focus: 'Datenmodelle, gespeicherter Zustand, Migrationen' },
  { id: 'betrieb', expert: 'betrieb', title: 'Betrieb und Fehlerfälle', titleEn: 'Operations and failure cases', focus: 'Fehlerfälle, Wiederholbarkeit, Performance, Betrieb' },
  { id: 'tests', expert: 'test', title: 'Tests und Aussagekraft', titleEn: 'Tests and what they prove', focus: 'ob die Tests die Akzeptanzkriterien wirklich belegen, auch neue und geänderte in sys42' },
  { id: 'anforderungen', expert: 'fachlichkeit', title: 'Anforderungen und Scope', titleEn: 'Requirements and scope', focus: 'Abdeckung der Stories, Änderungen außerhalb des Scopes, ob jede Änderung an sys42 durch Ticket oder Entscheidung gedeckt ist' },
  { id: 'dokumentation', expert: 'spezifikation', title: 'Dokumentation', titleEn: 'Documentation', focus: 'Aussagen in Dokumentation und Änderungsbeschreibung' },
  { id: 'projektregeln', expert: 'ux', title: 'Projektregeln und Accessibility', titleEn: 'Project rules and accessibility', focus: 'Projektregeln, UI/UX und Barrierefreiheit' },
  { id: 'security', expert: 'security', title: 'Security und Vertrauensgrenzen', titleEn: 'Security and trust boundaries', focus: 'Security, Vertrauensgrenzen, Abuse Stories und Threat Model' },
];

export const SECURITY_LENS = 'security';
