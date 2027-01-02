import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import type { AgentResult, AgentTask, Denial, Phase } from "./contract.ts";
import { Rules, baseList, type RuleInput } from "./rules.ts";

export type Action =
  | { kind: "read" | "write"; paths: string[] }
  | { kind: "shell"; command: string; bypassSandbox?: boolean }
  | { kind: "lookup" | "other"; name: string };

/** Ob eine Phase schreiben und Befehle ausführen darf. */
export function mayChange(phase: Phase): boolean {
  return baseList("writing_phases").includes(phase);
}

/** Geschützte Pfade im Worktree, für die Sandbox der Shell-Befehle. */
export function protectedPaths(worktree: string): string[] {
  return baseList("protected_paths").map((entry) => path.join(worktree, entry));
}

/**
 * Kennzeichnet den Inhalt einer Datei oder eines Ordners. Leeres zählt wie Fehlendes: Aus ihm führt niemand
 * etwas aus, und die Sandbox legt selbst leere Platzhalter an.
 */
function fingerprint(file: string): string {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return "";
  const hash = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");
  if (stat.isSymbolicLink()) return `link ${hash(readlinkSync(file))}`;
  if (stat.isDirectory()) {
    // Ein ganzes Repository ist zu groß. Im Worktree eines Features ist .git eine Datei.
    if (path.basename(file) === ".git") return "repository";
    const entries = readdirSync(file).sort().map((entry) => [entry, fingerprint(path.join(file, entry))]).filter(([, content]) => content !== "");
    return entries.length > 0 ? hash(JSON.stringify(entries)) : "";
  }
  return stat.size === 0 ? "" : hash(stat.isFile() ? readFileSync(file) : "keine Datei");
}

/**
 * Die Sandbox des Copilot SDK sperrt nur Pfade, die es schon gibt, und unter Windows lässt sich ein Ordner
 * darüber umbenennen, etwa .github. Vor einem Befehl aufgerufen, nennt das Ergebnis deshalb danach,
 * welche geschützte Konfiguration er angelegt, geändert oder entfernt hat.
 */
export function watchProtected(worktree: string): () => string | undefined {
  const before = protectedPaths(worktree).map((file) => ({ file, content: fingerprint(file) }));
  return () => {
    const changed = before.filter(({ file, content }) => fingerprint(file) !== content).map(({ file }) => path.relative(worktree, file));
    return changed.length > 0 ? `Ein Befehl hat geschützte Konfiguration angelegt oder geändert: ${changed.join(", ")}. Bitte prüfen und zurücksetzen.` : undefined;
  };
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

function relativeInside(worktree: string, file: string): string | undefined {
  const root = resolveReal(worktree);
  const relative = path.relative(root, resolveReal(path.resolve(root, file)));
  const outside = relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
  return outside ? undefined : relative;
}

/**
 * Gemeinsame Rechteprüfung für alle Runtimes. Es entscheiden die Rego-Regeln, ein Fehler gilt als Ablehnung.
 * Eine Instanz gehört zu genau einem Auftrag und sammelt dessen Ablehnungen.
 */
export class Gate {
  readonly denials: Denial[] = [];
  readonly #task: AgentTask;
  readonly #answers = new Map<string, Promise<boolean>>();

  readonly #rules: Rules;
  readonly #violation: () => string | undefined;

  /** Wirft, wenn sich die Regeln nicht laden lassen. */
  constructor(task: AgentTask) {
    this.#task = task;
    this.#rules = new Rules(task.rules);
    this.#violation = watchProtected(task.worktree);
  }

  /** Hat ein Shell-Befehl geschützte Konfiguration angelegt oder geändert, gilt der Run als gescheitert. */
  result(status: AgentResult["status"], text: string, error?: string): AgentResult {
    const violation = this.#violation();
    if (violation !== undefined && status !== "aborted") {
      status = "failed";
      error = [error, violation].filter(Boolean).join("\n");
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
      const target = action.kind === "shell" ? action.command : "name" in action ? action.name : action.paths.join(", ");
      const denial = { action: action.kind, target, reason };
      this.denials.push(denial);
      this.#task.onDenial?.(denial);
    }
    return reason;
  }

  async #reason(action: Action, callId?: string): Promise<string | undefined> {
    const decision = this.#rules.decide(this.#input(action));
    if (decision.effect === "deny") return decision.reason;
    if (decision.effect === "allow") return undefined;
    // Fragen kann die Factory die Person nur zu Befehlen.
    if (action.kind !== "shell") return "Zu diesem Aufruf gibt es keine Rückfrage.";
    return (await this.#askPerson(action.command, callId)) ? undefined : "Die verantwortliche Person hat den Befehl nicht bestätigt.";
  }

  /** Symlinks und Eigenheiten von Windows löst die Factory auf, die Regeln sehen nur das Ergebnis. */
  #input(action: Action): RuleInput {
    const { phase, worktree } = this.#task;
    if (action.kind === "shell") return { phase, action: "shell", command: action.command, unsandboxed: action.bypassSandbox === true };
    if ("name" in action) return { phase, action: action.kind, tool: action.name };
    const paths = action.paths.map((file) => {
      if (process.platform === "win32" && isAmbiguousOnWindows(file)) return { path: file, inside: false, ambiguous: true };
      const relative = relativeInside(worktree, file);
      return { path: relative?.replaceAll(path.sep, "/") ?? file, inside: relative !== undefined, ambiguous: false };
    });
    return { phase, action: action.kind, paths };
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
