/** Phasen eines Agenten-Runs. Die Phase bestimmt die Rechte, siehe rules/factory.rego. */
export type Phase = "planning" | "plan-review" | "implementation" | "review" | "refinement" | "discussion";

/** Regeldatei in Rego. */
export interface Rule {
  /** Pfad, erscheint in Fehlermeldungen. */
  name: string;
  rego: string;
}

/** Was ein Agent gerade tut, zur Anzeige. Für Ablauf und Rechte zählt nur das Ergebnis. */
export type AgentEvent =
  /** Eine neue Nachricht beginnt. Mit `schema` ist der Text der letzten Nachricht das JSON des Ergebnisses. */
  | { type: "message" }
  | { type: "text"; delta: string }
  /** Welches Modell geantwortet hat. Bei Copilot Fusion wählt es GitHub. */
  | { type: "model"; model: string }
  | { type: "tool"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool-end"; id: string; ok: boolean };

/** Lesende Abfrage, die der Aufrufer selbst ausführt. So braucht der Agent weder Netz noch Zugangsdaten. */
export interface LookupTool {
  /** Muss in den Regeln freigegeben sein, siehe lookup_tools in rules/factory.rego. */
  name: string;
  description: string;
  /** JSON Schema (Wurzel: object). Die Angaben kommen vom Modell, also vor Gebrauch prüfen. */
  parameters: Record<string, unknown>;
  run(input: unknown): Promise<string>;
}

export interface AgentTask {
  phase: Phase;
  /** Worktree des Features. Der Agent arbeitet nur darin. */
  worktree: string;
  prompt: string;
  /** Regeln des Projekts. Der Aufrufer liest sie aus einem freigegebenen Commit: Im Worktree könnte ein Agent sie geändert haben. */
  instructions?: string;
  /** Rego-Regeln des Projekts, aus demselben Commit. Sie können die Rechte nur einschränken, siehe rules.ts. */
  rules?: readonly Rule[];
  model: string;
  /** Zusätzliche Abfragen für diesen Auftrag. */
  tools?: readonly LookupTool[];
  /** Fragt die verantwortliche Person vor jedem Shell-Befehl. Ohne Antwortweg wird abgelehnt. */
  approveShell?: (command: string) => Promise<boolean>;
  /** Erfährt sofort, was Rechteprüfung oder Person ablehnen. */
  onDenial?: (denial: Denial) => void;
  signal?: AbortSignal;
  /** Erhält Text und Werkzeugaufrufe, während der Agent arbeitet. */
  onEvent?: (event: AgentEvent) => void;
  /** JSON Schema (Wurzel: object). Das Ergebnis steht dann geparst in AgentResult.data. */
  schema?: Record<string, unknown>;
}

export interface Denial {
  action: string;
  target: string;
  reason: string;
}

export interface AgentResult {
  status: "completed" | "failed" | "aborted";
  text: string;
  /** Nur bei gesetztem schema. Vom Modell geliefert, also vor Gebrauch fachlich prüfen. */
  data?: unknown;
  error?: string;
  /** Was Rechteprüfung oder Person abgelehnt haben. Was schon die Sandbox verhindert, fehlt hier. */
  denials: Denial[];
}

/** Einziger Zugang der Factory zu einem Agenten-SDK. */
export interface AgentRuntime {
  /**
   * Vor dem Start eines Runs prüfen: Grund, warum die Phase auf diesem Rechner nicht laufen darf, sonst undefined.
   * Mit `model` prüft die Anmeldung bei GitHub Copilot auch, ob das Konto dieses Modell nutzen darf.
   */
  unavailable(phase: Phase, model?: string): Promise<string | undefined>;
  run(task: AgentTask): Promise<AgentResult>;
}
