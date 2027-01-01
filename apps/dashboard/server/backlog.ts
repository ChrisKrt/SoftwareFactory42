import type { IssueType, Status, Ticket } from '@factory/workflow';

export interface Check {
  name: string;
  state: 'läuft' | 'bestanden' | 'fehlgeschlagen' | 'neutral';
  url: string | null;
}

export interface PullRequestStatus {
  number: number;
  url: string;
  title: string;
  state: 'offen' | 'gemergt' | 'geschlossen';
  checks: Check[];
  approvedBy: string[];
  changesRequestedBy: string[];
}

/** Zugriff auf Issues und Project mit der Anmeldung der Person. Agenten bekommen diesen Zugriff nie. */
export interface Backlog {
  login(): Promise<string>;
  /** Hinweise zur Einrichtung, z. B. fehlende Project-Nummer. */
  notices(): Promise<string[]>;
  list(): Promise<Ticket[]>;
  get(number: number): Promise<Ticket>;
  sprints(): Promise<string[]>;
  /** Ohne Typ landet das Ticket ohne Status in der Inbox, sonst im Backlog. */
  create(input: { type: IssueType | null; title: string; body: string; parent: number | null }): Promise<Ticket>;
  /** Legt eine Task als Sub-Issue an. Tasks fehlen in `list`, weil sie keine Arbeitspakete sind. */
  createTask(parent: number, title: string): Promise<number>;
  /** Offene Tasks eines Tickets. */
  openTasks(parent: number): Promise<number[]>;
  updateContent(number: number, content: { title: string; body: string }): Promise<void>;
  setType(number: number, type: IssueType): Promise<void>;
  setParent(number: number, parent: number): Promise<void>;
  comment(number: number, body: string): Promise<void>;
  setStatus(number: number, status: Status): Promise<void>;
  setSprint(number: number, sprint: string | null): Promise<void>;
  setAssignees(number: number, logins: string[]): Promise<void>;
  addLabel(number: number, label: string): Promise<void>;
  close(number: number, reason: 'completed' | 'not_planned'): Promise<void>;
  /** Wer Titel oder Text zuletzt geändert hat; null, wenn GitHub es nicht verrät. */
  lastEditor(number: number): Promise<string | null>;
  /** Jüngster PR, dessen Branch mit dem Präfix beginnt. */
  pullRequest(branchPrefix: string): Promise<PullRequestStatus | null>;
}
