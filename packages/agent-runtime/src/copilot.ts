import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { CopilotClient, RuntimeConnection, ToolSet } from "@microsoft/copilot-sdk";
import type { CopilotSession, PermissionRequest, SandboxConfig, SessionEvent } from "@microsoft/copilot-sdk";
import type { AgentEvent, AgentResult, AgentRuntime, AgentTask, Phase } from "./contract.ts";
import { isolate, message, projectInstructions } from "./isolation.ts";
import { Gate, mayChange, protectedPaths, type Action } from "./policy.ts";

export type CopilotAuth =
  /** Claude direkt über die Anthropic API, ohne Copilot-Abo. */
  | { kind: "anthropic"; apiKey: string; baseUrl?: string }
  /** Modelle aus dem Copilot-Abo der angemeldeten Person. */
  | { kind: "github"; token: string };

const PROVIDER = "anthropic";
const READ_TOOLS = ["view", "grep", "glob"];
const CHANGE_TOOLS = [
  "create", "edit",
  "bash", "read_bash", "stop_bash",
  "powershell", "read_powershell", "stop_powershell",
];
/** Größter Wert, den setTimeout annimmt. Abgebrochen wird über AgentTask.signal. */
const NO_TIMEOUT = 2 ** 31 - 1;

export function toAction(request: PermissionRequest): Action {
  // Jede Bitte, die Sandbox zu verlassen oder zu lockern, wird abgelehnt.
  const loosens =
    ("requestSandboxBypass" in request && request.requestSandboxBypass === true) ||
    ("requestSandboxPermissive" in request && request.requestSandboxPermissive === true) ||
    ("sandboxPathGrant" in request && request.sandboxPathGrant !== undefined);
  if (request.kind === "shell") return { kind: "shell", command: request.fullCommandText, bypassSandbox: loosens };
  if (loosens) return { kind: "other", name: `${request.kind} ohne Sandbox` };
  switch (request.kind) {
    case "read":
      return { kind: "read", paths: defined([request.path, request.resolvedPath]) };
    case "write": {
      const edited = (request.fileEdits ?? []).flatMap((edit) => [edit.before?.path, edit.after?.path]);
      return { kind: "write", paths: defined([request.fileName, request.resolvedPath, ...edited]) };
    }
    default:
      return { kind: "other", name: request.kind };
  }
}

function defined(paths: (string | undefined)[]): string[] {
  return [...new Set(paths.filter((file) => file !== undefined))];
}

/** Ereignisse von Unteragenten bleiben außen vor. */
export function toEvent(event: SessionEvent): AgentEvent | undefined {
  if (event.agentId !== undefined) return undefined;
  switch (event.type) {
    case "assistant.message_start":
      return { type: "message" };
    case "assistant.message_delta":
      return { type: "text", delta: event.data.deltaContent };
    case "tool.execution_start": {
      const input = event.data.arguments;
      return { type: "tool", id: event.data.toolCallId, name: event.data.toolName, input: typeof input === "object" && input !== null && !Array.isArray(input) ? input : {} };
    }
    case "tool.execution_complete":
      return { type: "tool-end", id: event.data.toolCallId, ok: event.data.success };
    default:
      return undefined;
  }
}

/**
 * Bei einem Git-Worktree liegt das Repository außerhalb. Unter Windows sperrt die Sandbox es ganz,
 * ohne Leserecht scheitern dort selbst "git status" und "git diff".
 */
function repositoryDirectory(worktree: string): string[] {
  const link = path.join(worktree, ".git");
  if (!existsSync(link) || statSync(link).isDirectory()) return [];
  const target = /^gitdir: (.+)$/m.exec(readFileSync(link, "utf8"))?.[1]?.trim();
  if (target === undefined) return [];
  const directory = path.resolve(worktree, target);
  const common = path.join(directory, "commondir");
  return [existsSync(common) ? path.resolve(directory, readFileSync(common, "utf8").trim()) : directory];
}

/** Schreiben nur im Worktree, kein Netz, kein Ausweg. */
export function sandboxFor(worktree: string): SandboxConfig {
  return {
    enabled: true,
    allowBypass: false,
    userPolicy: {
      filesystem: { readonlyPaths: [...protectedPaths(worktree), ...repositoryDirectory(worktree)] },
      network: { allowOutbound: false, allowLocalNetwork: false },
    },
  };
}

/** Grund, warum die Sandbox auf diesem Rechner nicht läuft, sonst undefined. */
export async function sandboxProblem(client: CopilotClient): Promise<string | undefined> {
  const { supported, reason, capabilities } = await client.rpc.sandbox.getHostSupport();
  if (!supported) return `Die Sandbox ist nicht verfügbar: ${reason ?? "kein Grund genannt"}`;
  const shell = capabilities.find((capability) => capability.name === "shell");
  return shell?.supported === false ? `Die Sandbox kann keine Shell ausführen: ${shell.reason ?? "kein Grund genannt"}` : undefined;
}

/** Grund, warum das Konto nicht arbeiten kann, sonst undefined. Fragt GitHub, verbraucht aber kein Kontingent. */
export async function accountProblem(client: Pick<CopilotClient, "getAuthStatus" | "listModels">, model?: string): Promise<string | undefined> {
  const { isAuthenticated, statusMessage } = await client.getAuthStatus();
  if (!isAuthenticated) return `GitHub Copilot nimmt die Anmeldung nicht an: ${statusMessage ?? "kein Grund genannt"}`;
  const usable = (await client.listModels()).filter((entry) => entry.policy?.state !== "disabled").map((entry) => entry.id);
  if (model === undefined || usable.includes(model)) return undefined;
  return `Das Modell ${model} ist für dieses Copilot-Konto nicht verfügbar. Verfügbar: ${usable.join(", ") || "keines"}`;
}

export class CopilotRuntime implements AgentRuntime {
  readonly id = "copilot";
  readonly #auth: CopilotAuth;

  constructor(auth: CopilotAuth) {
    this.#auth = auth;
  }

  async unavailable(phase: Phase, model?: string): Promise<string | undefined> {
    const auth = this.#auth;
    if (!mayChange(phase) && auth.kind !== "github") return undefined;
    const isolation = isolate();
    const client = new CopilotClient({
      mode: "empty",
      runtime: RuntimeConnection.forSpawnedStdio({ baseDirectory: isolation.home, workingDirectory: isolation.home, env: isolation.env }),
      github: { useLoggedInUser: false, ...(auth.kind === "github" ? { token: auth.token } : {}) },
    });
    try {
      await client.start();
      const problem = mayChange(phase) ? await sandboxProblem(client) : undefined;
      return problem ?? (auth.kind === "github" ? await accountProblem(client, model) : undefined);
    } catch (error) {
      return message(error);
    } finally {
      await client.stop().catch(() => {});
      await isolation.dispose();
    }
  }

  async run(task: AgentTask): Promise<AgentResult> {
    const gate = new Gate(task);
    const result = gate.result.bind(gate);
    if (task.signal?.aborted) return result("aborted", "");

    const isolation = isolate();
    const auth = this.#auth;
    const client = new CopilotClient({
      mode: "empty",
      // Eigener Prozess: nur so lässt sich die Umgebung begrenzen, die Shell-Befehle erben.
      runtime: RuntimeConnection.forSpawnedStdio({ baseDirectory: isolation.home, workingDirectory: task.worktree, env: isolation.env }),
      github: { useLoggedInUser: false, ...(auth.kind === "github" ? { token: auth.token } : {}) },
      observability: { logLevel: "error" },
    });
    let session: CopilotSession | undefined;
    const onAbort = () => void (session ? session.abort() : client.forceStop()).catch(() => {});
    task.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await client.start();
      const problem = mayChange(task.phase) ? await sandboxProblem(client) : undefined;
      if (problem !== undefined) return result("failed", "", problem);
      const content = projectInstructions(task.worktree);
      session = await client.createSession({
        ...(auth.kind === "anthropic"
          ? {
              model: `${PROVIDER}/${task.model}`,
              github: { capi: { enabled: false } },
              inference: {
                providers: [{ name: PROVIDER, type: "anthropic" as const, baseUrl: auth.baseUrl ?? "https://api.anthropic.com", apiKey: auth.apiKey }],
                models: [{ provider: PROVIDER, id: task.model }],
              },
            }
          : { model: task.model }),
        workingDirectory: task.worktree,
        ...(task.onEvent ? { events: { streaming: true } } : {}),
        tools: { availableTools: new ToolSet().addBuiltIn(mayChange(task.phase) ? [...READ_TOOLS, ...CHANGE_TOOLS] : READ_TOOLS) },
        instructions: { skipCustomInstructions: true },
        ...(content ? { systemMessage: { mode: "append" as const, content } } : {}),
        permissions: {
          sandbox: sandboxFor(task.worktree),
          onRequest: async (request) => {
            const reason = await gate.check(toAction(request), "toolCallId" in request ? request.toolCallId : undefined);
            return reason === undefined ? { kind: "approve-once" } : { kind: "reject", feedback: reason };
          },
        },
      });
      if (task.signal?.aborted) return result("aborted", "");
      const { onEvent } = task;
      if (onEvent) {
        session.on((event) => {
          const known = toEvent(event);
          if (known) onEvent(known);
        });
      }
      const answer = await session.sendAndWait({ prompt: task.prompt, ...(task.schema ? { responseSchema: task.schema } : {}) }, NO_TIMEOUT);
      if (task.signal?.aborted) return result("aborted", "");
      if (!answer) return result("failed", "", "Der Agent hat keine Antwort geliefert.");
      const text = answer.data.content;
      return task.schema ? { ...result("completed", text), data: JSON.parse(text) } : result("completed", text);
    } catch (error) {
      return task.signal?.aborted ? result("aborted", "") : result("failed", "", message(error));
    } finally {
      task.signal?.removeEventListener("abort", onAbort);
      await session?.disconnect().catch(() => {});
      await client.stop().catch(() => {});
      await isolation.dispose();
    }
  }
}
