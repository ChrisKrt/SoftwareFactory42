import type { PullRequestRef, TestStatus } from './model.ts';

/** Was der Ablauf von der Agentenruntime braucht. Rechte und Sandbox setzt die Runtime je Phase durch. */
export type AgentPhase = 'planung' | 'planreview' | 'tests' | 'implementierung' | 'review' | 'refinement' | 'diskussion';

/** Was ein Agent gerade tut, zur Anzeige. Mit `outputSchema` ist der Text der letzten Nachricht das JSON des Ergebnisses. */
export type AgentEvent =
  | { type: 'message' }
  | { type: 'text'; delta: string }
  /** Welches Modell geantwortet hat, falls die Runtime es nennt. */
  | { type: 'model'; model: string }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool-end'; id: string; ok: boolean };

/** Regeldatei in Rego aus dem Start-Commit. */
export interface Rule {
  name: string;
  rego: string;
}

/** Lesende Abfrage, die das Dashboard für den Agenten ausführt. */
export interface LookupTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run(input: unknown): Promise<string>;
}

export interface AgentTask {
  phase: AgentPhase;
  /** Anzeigename, z. B. „Planungsagent“ oder „Review: Dokumentation“. */
  role: string;
  worktree: string;
  prompt: string;
  /** Regeln des Projekts aus dem Start-Commit, nicht aus dem Worktree. Leer, wenn es keine gibt. */
  instructions: string;
  /** Rego-Regeln des Projekts aus dem Start-Commit. Sie können die Rechte nur einschränken. */
  rules: readonly Rule[];
  /** JSON-Schema, dem das Ergebnis entsprechen muss. null: Das Ergebnis ist freier Text. */
  outputSchema: Record<string, unknown> | null;
  tools?: readonly LookupTool[];
  signal: AbortSignal;
  /** Wird vor jedem Shell-Befehl gefragt. */
  confirmShell(command: string): Promise<boolean>;
  onEvent?(event: AgentEvent): void;
  /** Erfährt, was Rechteprüfung oder Person ablehnen, mit Grund. */
  onDenial?(denial: { target: string; reason: string }): void;
}

export interface AgentRuntime {
  readonly name: string;
  /** Grund, warum hier kein Run möglich ist, z. B. eine fehlende Sandbox. Sonst undefined. */
  unavailable(): Promise<string | undefined>;
  /** Wirft bei Agenten- oder Tool-Fehlern; der Ablauf übergibt dann an die Person. */
  run(task: AgentTask): Promise<unknown>;
}

export interface TestReport {
  exitCode: number;
  cases: { name: string; status: TestStatus | 'übersprungen' }[];
  /** Gekürzte Ausgabe für die Fehlersuche des Agenten. */
  output: string;
}

export interface Screenshots {
  /** PNG-Dateien nach Name ohne Endung. */
  images: Map<string, Uint8Array>;
  /** Warum die Aufnahme scheiterte. */
  problem: string | null;
  /** Gekürzte Ausgabe für die Fehlersuche des Agenten. */
  output: string;
}

export interface StackedCommit {
  message: string;
  files: { path: string; from: string }[];
}

/** Arbeitskopie eines Runs: eigener Branch in eigenem Worktree. */
export interface Workspace {
  readonly path: string;
  readonly branch: string;
  /** Installiert, was die Tests im frischen Worktree brauchen. */
  prepare(signal: AbortSignal): Promise<void>;
  head(): Promise<string>;
  /** Geänderte und neue Dateien gegenüber einem Commit, auch wenn der Agent selbst committet hat. */
  changedFiles(since: string): Promise<string[]>;
  /** Änderungen als Text. Review-Agenten haben keine Shell und können sie nicht selbst ermitteln. */
  diff(since: string): Promise<string>;
  /** Committet alles Offene und liefert den neuen Stand; ohne Änderungen den bisherigen. */
  commit(message: string): Promise<string>;
  /**
   * Ersetzt alle Commits seit `base` durch diese, ohne den Endstand zu ändern.
   * Jeder übernimmt auf seinem Vorgänger die genannten Dateien aus dem Stand `from`.
   */
  restack(base: string, commits: readonly StackedCommit[]): Promise<void>;
  /** Lesbarer Testbefehl, den die Person vorher bestätigt. */
  readonly testCommand: string;
  runTests(signal: AbortSignal): Promise<TestReport>;
  /** Lesbarer Befehl, der Screenshots aufnimmt. null: Das Repository hat keinen. */
  readonly screenshotCommand: string | null;
  takeScreenshots(signal: AbortSignal): Promise<Screenshots>;
  /** Macht Bilder für den PR abrufbar, ohne sie auf main zu bringen. Liefert die Adressen nach Name. */
  publishScreenshots(images: ReadonlyMap<string, Uint8Array>): Promise<Map<string, string>>;
  /** Inhalt einer Datei in einem Commit. null: Es gibt sie dort nicht. */
  read(commit: string, path: string): Promise<string | null>;
  isTestFile(path: string): boolean;
  push(): Promise<void>;
}

export interface PullRequestPort {
  create(input: { branch: string; title: string; body: string }): Promise<PullRequestRef>;
}
