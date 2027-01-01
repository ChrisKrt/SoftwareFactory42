/** Die zwölf Review-Karten aus Abschnitt 7 des Konzepts. Security läuft immer zuletzt. */
export interface Lens {
  id: string;
  title: string;
  focus: string;
}

export const LENSES: readonly Lens[] = [
  { id: 'verhalten', title: 'Verhalten und Schnittstellen', focus: 'Verhalten, Schnittstellenverträge, fachliche Korrektheit' },
  { id: 'reichweite', title: 'Reichweite und Aufrufer', focus: 'betroffene Aufrufer und Seiteneffekte außerhalb des Diffs' },
  { id: 'design', title: 'Design und Komplexität', focus: 'Design, Code- und Design-Patterns, unnötige Komplexität' },
  { id: 'wiederverwendung', title: 'Wiederverwendung', focus: 'Duplikate und vorhandener Code, der genutzt werden sollte' },
  { id: 'annahmen', title: 'Externe Annahmen', focus: 'Annahmen über Tools, Bibliotheken und Konfiguration' },
  { id: 'daten', title: 'Daten und Zustand', focus: 'Datenmodelle, gespeicherter Zustand, Migrationen' },
  { id: 'betrieb', title: 'Betrieb und Fehlerfälle', focus: 'Fehlerfälle, Wiederholbarkeit, Performance, Betrieb' },
  { id: 'tests', title: 'Tests und Aussagekraft', focus: 'ob die Tests die Akzeptanzkriterien wirklich belegen' },
  { id: 'anforderungen', title: 'Anforderungen und Scope', focus: 'Abdeckung der Stories und Änderungen außerhalb des Scopes' },
  { id: 'dokumentation', title: 'Dokumentation', focus: 'Aussagen in Dokumentation und Änderungsbeschreibung' },
  { id: 'projektregeln', title: 'Projektregeln und Accessibility', focus: 'Projektregeln, UI/UX und Barrierefreiheit' },
  { id: 'security', title: 'Security und Vertrauensgrenzen', focus: 'Security, Vertrauensgrenzen, Abuse Stories und Threat Model' },
];

export const SECURITY_LENS = 'security';
