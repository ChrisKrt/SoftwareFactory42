import { lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import type { AgentResult, AgentTask, Denial, Phase } from "./contract.ts";

export type Action =
  | { kind: "read" | "write"; paths: string[] }
  | { kind: "shell"; command: string; bypassSandbox?: boolean }
  | { kind: "other"; name: string };

/** Nur die Implementierung darf schreiben und Befehle ausführen. */
export function mayChange(phase: Phase): boolean {
  return phase === "implementation";
}

/**
 * Git, Editoren und Agenten führen daraus Befehle aus, und zwar außerhalb der Sandbox.
 * Wer das ändern könnte, käme beim nächsten Commit oder Run ungeschützt zum Zug.
 */
const PROTECTED = [
  ".git", ".claude", ".copilot", ".mcp.json", ".vscode",
  ".github/hooks", ".github/copilot", ".github/mcp.json",
];

/** Geschützte Pfade im Worktree, für die Sandbox der Shell-Befehle. */
export function protectedPaths(worktree: string): string[] {
  return PROTECTED.map((entry) => path.join(worktree, entry));
}

/** Leere Dateien und Ordner zählen nicht: Die Sandbox des Claude Agent SDK legt sie als Platzhalter an. */
function hasContent(file: string): boolean {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return false;
  if (stat.isDirectory()) return readdirSync(file).some((entry) => hasContent(path.join(file, entry)));
  return stat.isSymbolicLink() || stat.size > 0;
}

function isProtected(relative: string): boolean {
  const parts = relative.toLowerCase().split(path.sep);
  const normalized = parts.join("/");
  return parts.includes(".git") || PROTECTED.some((entry) => normalized === entry || normalized.startsWith(`${entry}/`));
}

/** Löst Symlinks auf, auch wenn das Ziel selbst noch nicht existiert. */
function resolveReal(file: string, depth = 0): string {
  if (depth > 100) throw new Error("Der Pfad enthält zu viele Ebenen oder Links.");
  const current = path.resolve(file);
  try {
    return realpathSync.native(current);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const parent = path.dirname(current);
  if (parent === current) return current;
  const realParent = resolveReal(parent, depth + 1);
  // Ein Link ins Leere: Schreiben würde sein Ziel anlegen, also zählt das Ziel.
  if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
    return resolveReal(path.resolve(realParent, readlinkSync(current)), depth + 1);
  }
  return path.join(realParent, path.basename(current));
}

/** Windows öffnet hier etwas anderes, als dasteht: Gerätepfade, Datenströme, "C:x", Punkt oder Leerzeichen am Ende. */
export function isAmbiguousOnWindows(file: string): boolean {
  const normalized = file.replaceAll("/", "\\");
  const rest = normalized.replace(/^[a-z]:(?=\\)/i, "");
  return /^\\\\[?.]\\/.test(normalized) || rest.includes(":") || rest.split("\\").some((part) => part !== "." && part !== ".." && /[. ]$/.test(part));
}

/** Steuer- und Richtungszeichen könnten der Person einen anderen Befehl zeigen, als ausgeführt wird. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

function relativeInside(worktree: string, file: string): string | undefined {
  const root = resolveReal(worktree);
  const relative = path.relative(root, resolveReal(path.resolve(root, file)));
  const outside = relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
  return outside ? undefined : relative;
}

/**
 * Gemeinsame Rechteprüfung für alle Runtimes. Unbekanntes wird abgelehnt.
 * Eine Instanz gehört zu genau einem Auftrag und sammelt dessen Ablehnungen.
 */
export class Gate {
  readonly denials: Denial[] = [];
  readonly #task: AgentTask;
  readonly #answers = new Map<string, Promise<boolean>>();

  readonly #missing: string[];

  constructor(task: AgentTask) {
    this.#task = task;
    this.#missing = protectedPaths(task.worktree).filter((file) => !hasContent(file));
  }

  /**
   * Die Sandbox des Copilot SDK sperrt nur Pfade, die es schon gibt. Hat ein Shell-Befehl
   * geschützte Konfiguration neu angelegt, gilt der Run deshalb als gescheitert.
   */
  result(status: AgentResult["status"], text: string, error?: string): AgentResult {
    const created = this.#missing.filter(hasContent).map((file) => path.relative(this.#task.worktree, file));
    if (created.length > 0 && status !== "aborted") {
      status = "failed";
      error = [error, `Ein Befehl hat geschützte Konfiguration angelegt: ${created.join(", ")}. Bitte prüfen und entfernen.`].filter(Boolean).join("\n");
    }
    return { status, text, denials: this.denials, ...(error === undefined ? {} : { error }) };
  }

  /** Liefert den Ablehnungsgrund oder undefined, wenn die Aktion erlaubt ist. */
  async check(action: Action, callId?: string): Promise<string | undefined> {
    let reason: string | undefined;
    try {
      reason = await this.#reason(action, callId);
    } catch (error) {
      reason = `Prüfung fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (reason !== undefined) {
      const target = action.kind === "shell" ? action.command : action.kind === "other" ? action.name : action.paths.join(", ");
      this.denials.push({ action: action.kind, target, reason });
    }
    return reason;
  }

  async #reason(action: Action, callId?: string): Promise<string | undefined> {
    const { phase, worktree } = this.#task;
    if (action.kind === "other") return "Dieses Werkzeug ist nicht freigegeben.";
    if (action.kind !== "read" && !mayChange(phase)) return `Die Phase ${phase} ist nur lesend.`;
    if (action.kind === "shell") {
      if (action.bypassSandbox) return "Befehle außerhalb der Sandbox sind nicht erlaubt.";
      if (HIDDEN.test(action.command)) return "Der Befehl enthält unsichtbare Zeichen und lässt sich nicht verlässlich bestätigen.";
      return (await this.#askPerson(action.command, callId)) ? undefined : "Die verantwortliche Person hat den Befehl nicht bestätigt.";
    }
    for (const file of action.paths) {
      if (process.platform === "win32" && isAmbiguousOnWindows(file)) return "Der Pfad ist unter Windows mehrdeutig.";
      const relative = relativeInside(worktree, file);
      if (relative === undefined) return "Der Pfad liegt außerhalb des Worktrees.";
      if (action.kind === "write" && isProtected(relative)) return "Git- und Agentenkonfiguration ist geschützt.";
    }
    return undefined;
  }

  /** Ein SDK darf für denselben Aufruf mehrfach fragen, die Person aber nur einmal. */
  #askPerson(command: string, callId?: string): Promise<boolean> {
    const ask = async () => (await this.#task.approveShell?.(command)) === true;
    if (callId === undefined) return ask();
    const key = `${callId}\n${command}`;
    const known = this.#answers.get(key) ?? ask();
    this.#answers.set(key, known);
    return known;
  }
}
