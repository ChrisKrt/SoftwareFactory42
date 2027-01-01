import { realpathSync } from "node:fs";
import path from "node:path";
import type { AgentTask, Denial, Phase } from "./contract.ts";

export type Action =
  | { kind: "read" | "write"; paths: string[] }
  | { kind: "shell"; command: string; bypassSandbox?: boolean }
  | { kind: "other"; name: string };

/** Nur die Implementierung darf schreiben und Befehle ausführen. */
export function mayChange(phase: Phase): boolean {
  return phase === "implementation";
}

/** Löst Symlinks auf, auch wenn das Ziel selbst noch nicht existiert. */
function resolveReal(file: string): string {
  const missing: string[] = [];
  let current = path.resolve(file);
  for (;;) {
    try {
      return path.join(realpathSync.native(current), ...missing);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(file);
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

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

  constructor(task: AgentTask) {
    this.#task = task;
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
      return (await this.#askPerson(action.command, callId)) ? undefined : "Die verantwortliche Person hat den Befehl nicht bestätigt.";
    }
    for (const file of action.paths) {
      const relative = relativeInside(worktree, file);
      if (relative === undefined) return "Der Pfad liegt außerhalb des Worktrees.";
      if (action.kind === "write" && relative.split(path.sep)[0]?.toLowerCase() === ".git") return "Git-Verwaltungsdaten sind geschützt.";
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
