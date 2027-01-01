import { CopilotClient, RuntimeConnection, type CopilotSession } from "@microsoft/copilot-sdk";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { sandboxFor, sandboxProblem } from "./copilot.ts";
import { isolate, message } from "./isolation.ts";
import { watchProtected } from "./policy.ts";

export interface SandboxedCommand {
  /** Läuft in der Shell des Systems: bash, unter Windows PowerShell. */
  command: string;
  /** Arbeitsverzeichnis und einziger beschreibbarer Ort neben dem Temp-Verzeichnis. */
  worktree: string;
  signal?: AbortSignal;
}

export interface CommandResult {
  status: "completed" | "failed" | "aborted";
  /** Nur bei "completed". Ein Wert ungleich 0 heißt: Der Befehl lief und schlug fehl. */
  exitCode?: number;
  /** Standard- und Fehlerausgabe gemeinsam. */
  output: string;
  error?: string;
}

/** Ohne Modell nicht erreichbar. Das SDK verlangt einen Anbieter, aufgerufen wird er nie. */
const UNUSED = { name: "unbenutzt", type: "anthropic" as const, baseUrl: "http://127.0.0.1:9", apiKey: "nicht-verwendeter-schluessel" };

/**
 * Führt einen Befehl der Factory in der Sandbox des Copilot SDK aus, ohne Modell, Netz und Zugangsdaten.
 * Gedacht für Testläufe, denn sie führen Code aus, den ein Agent geschrieben hat.
 */
export async function runSandboxed({ command, worktree, signal }: SandboxedCommand): Promise<CommandResult> {
  if (signal?.aborted) return { status: "aborted", output: "" };
  const violated = watchProtected(worktree);
  const isolation = isolate();
  const client = new CopilotClient({
    mode: "empty",
    runtime: RuntimeConnection.forSpawnedStdio({ baseDirectory: isolation.home, workingDirectory: worktree, env: isolation.env }),
    github: { useLoggedInUser: false },
    observability: { logLevel: "error" },
  });
  const onAbort = () => void client.forceStop().catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    await client.start();
    const problem = await sandboxProblem(client);
    if (problem !== undefined) return { status: "failed", output: "", error: problem };
    const session = await client.createSession({
      model: `${UNUSED.name}/keines`,
      github: { capi: { enabled: false } },
      inference: { providers: [UNUSED], models: [{ provider: UNUSED.name, id: "keines" }] },
      workingDirectory: worktree,
      tools: { availableTools: [] },
      instructions: { skipCustomInstructions: true },
      permissions: {
        sandbox: sandboxFor(worktree),
        onRequest: () => ({ kind: "reject" }),
      },
    });
    const leak = await probe(session);
    if (signal?.aborted) return { status: "aborted", output: "" };
    if (leak !== undefined) return { status: "failed", output: "", error: leak };
    const result = await session.rpc.shell.executeUserRequested({ requestId: "befehl", command: withExitCode(command) });
    if (signal?.aborted) return { status: "aborted", output: result.output };
    if (typeof result.exitCode !== "number") {
      return { status: "failed", output: result.output, error: result.error ?? "Der Befehl lieferte keinen Exit-Code." };
    }
    const violation = violated();
    if (violation !== undefined) return { status: "failed", output: result.output, error: violation };
    return { status: "completed", exitCode: result.exitCode, output: result.output };
  } catch (error) {
    return signal?.aborted ? { status: "aborted", output: "" } : { status: "failed", output: "", error: message(error) };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await client.stop().catch(() => {});
    await isolation.dispose();
  }
}

/** PowerShell meldet sonst für jedes fehlgeschlagene Programm 1 statt dessen Exit-Code. */
function withExitCode(command: string): string {
  if (process.platform !== "win32") return command;
  return `${command}\n$factoryOk = $?\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }\nif (-not $factoryOk) { exit 1 }`;
}

/**
 * Das SDK meldet für diesen Weg nicht, ob die Sandbox greift, und ohne Sandbox sieht sein Fehler aus
 * wie ein Exit-Code 1. Deshalb eine Probe: Die Shell muss laufen und darf einen Köder nicht lesen.
 */
async function probe(session: CopilotSession): Promise<string | undefined> {
  const directory = mkdtempSync(path.join(homedir(), ".factory-probe-"));
  try {
    const bait = path.join(directory, "koeder.txt");
    const [alive, secret] = [randomUUID(), randomUUID()];
    writeFileSync(bait, secret);
    const quoted = process.platform === "win32" ? bait.replaceAll("'", "''") : bait.replaceAll("'", "'\\''");
    // echo und cat gibt es in bash und in PowerShell.
    const { output, error } = await session.rpc.shell.executeUserRequested({ requestId: "probe", command: `echo ${alive}; cat '${quoted}'` });
    if (output.includes(secret)) return "Die Sandbox hält Befehle nicht vom Benutzerverzeichnis fern.";
    return output.includes(alive) ? undefined : `In der Sandbox startet keine Shell: ${error ?? output}`;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
