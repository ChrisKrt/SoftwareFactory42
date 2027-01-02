/** Begriffe wie im Glossar unter sys42/spec/wiki/domain-terms. */

export const STATUSES = ['Backlog', 'Ready', 'Doing', 'In Review', 'Done'] as const;
export type Status = (typeof STATUSES)[number];

export const ISSUE_TYPES = ['Feature', 'User Story', 'Bug', 'Chore'] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

/** Todo des Implementierungsagenten, als Sub-Issue an Story, Bug oder Chore. Kein eigenes Arbeitspaket im Backlog. */
export const TASK_TYPE = 'Task';
export interface Task {
  /** null, solange das Issue noch nicht angelegt ist. */
  number: number | null;
  title: string;
}

export const LANGUAGES = ['de', 'en'] as const;
/** Sprache der Oberfläche. Ihr folgen Commits und Tickets (CON-004). */
export type Language = (typeof LANGUAGES)[number];

/** Steht an einer Story, sobald sie einmal auf `Doing` war (CC-001). */
export const LOCK_LABEL = 'inhalt-gesperrt';
export const OBSOLETE_LABEL = 'obsolete';

export interface Ticket {
  number: number;
  title: string;
  body: string;
  url: string;
  type: IssueType | null;
  /** null: Das Issue liegt nicht im Project oder hat dort keinen Status. */
  status: Status | null;
  open: boolean;
  labels: string[];
  assignees: string[];
  parent: number | null;
  sprint: string | null;
}

/** Die Inbox zeigt offene Tickets, über die noch niemand entschieden hat (CC-001). */
export const inInbox = (ticket: Pick<Ticket, 'open' | 'status'>): boolean => ticket.open && ticket.status === null;

/** Issue-Nummer mit Adresse. */
export type TicketRef = Pick<Ticket, 'number' | 'url'>;

export interface Criterion {
  /** Stabil innerhalb eines Runs, z. B. `#12-AK1`. */
  id: string;
  story: number;
  title: string;
  gherkin: string;
}

export const SEVERITIES = ['blocker', 'hinweis'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  id: string;
  lens: string;
  severity: Severity;
  title: string;
  detail: string;
  file: string | null;
  line: number | null;
  /** Issue-Nummer oder ID einer Seite der Spezifikation, der das Finding zugeordnet ist. */
  relatesTo: string;
  /** belegt: am Code nachgewiesen. offen: Verdacht, nicht nachgewiesen. */
  evidence: 'belegt' | 'offen';
}

export interface AcceptedFinding {
  finding: Finding;
  reason: string;
  acceptedBy: string;
}

export const PHASES = ['planung', 'planreview', 'tests', 'implementierung', 'review', 'pull-request'] as const;
export type Phase = (typeof PHASES)[number];

/** Umfang der Planung eines Runs. Ein Planreview ohne Plan gibt es nicht. */
export const PLANNING_MODES = ['mit-review', 'ohne-review', 'ohne'] as const;
export type PlanningMode = (typeof PLANNING_MODES)[number];

/** Die Phasen, die ein Run mit diesem Planungsumfang durchläuft. */
/** Ein Chore ändert kein Verhalten und hat deshalb keine Phase für neue Akzeptanztests. */
export function phasesOf(planning: PlanningMode, kind: RunState['kind'] = 'feature'): Phase[] {
  return PHASES.filter((phase) => (phase === 'planung' ? planning !== 'ohne' : phase === 'planreview' ? planning === 'mit-review' : phase !== 'tests' || kind !== 'chore'));
}

export type Outcome = 'läuft' | 'pr-offen' | 'übergeben' | 'ungültig' | 'abgebrochen';

export type TestStatus = 'bestanden' | 'fehlgeschlagen' | 'nicht ausführbar';

export interface CriterionState extends Criterion {
  test: { file: string; name: string } | null;
  status: TestStatus | null;
}

export interface LensResult {
  lens: string;
  state: 'wartet' | 'läuft' | 'fertig' | 'fehler';
  checked: string;
  notChecked: string;
  findings: Finding[];
}

export interface ReviewRound {
  number: number;
  commit: string;
  lenses: LensResult[];
}

export type HumanRequest =
  | { id: string; kind: 'shell'; role: string; command: string }
  | { id: string; kind: 'entscheidung'; question: string }
  | { id: string; kind: 'findings'; findings: Finding[] };

export type HumanAnswer =
  | { kind: 'shell'; allow: boolean }
  | { kind: 'entscheidung'; text: string }
  | { kind: 'findings'; decision: 'akzeptieren'; reason: string }
  | { kind: 'findings'; decision: 'beheben' };

export interface RunEvent {
  at: string;
  text: string;
  level: 'info' | 'warnung' | 'fehler';
}

export interface PullRequestRef {
  number: number;
  url: string;
}

export interface RunState {
  id: string;
  /** Bei einem Bug oder Chore steht er selbst unter feature und stories. */
  kind: 'feature' | 'bug' | 'chore';
  feature: { number: number; title: string };
  /** Beschreibung und Tasks meldet der Implementierungsagent. Sie stehen später im Commit der Story. */
  stories: { number: number; title: string; description: string; tasks: Task[] }[];
  startedBy: string;
  startedAt: string;
  baseCommit: string;
  branch: string;
  worktree: string;
  planning: PlanningMode;
  phase: Phase;
  outcome: Outcome;
  reason: string | null;
  criteria: CriterionState[];
  rounds: ReviewRound[];
  accepted: AcceptedFinding[];
  waiting: HumanRequest[];
  events: RunEvent[];
  pullRequest: PullRequestRef | null;
}
