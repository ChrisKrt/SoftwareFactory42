import { CopilotClient, RuntimeConnection, ToolSet } from "@microsoft/copilot-sdk";
import type { CopilotSession, PermissionRequest } from "@microsoft/copilot-sdk";
import type { AgentResult, AgentRuntime, AgentTask, Phase } from "./contract.ts";
import { isolate, message, projectInstructions } from "./isolation.ts";
import { Gate, mayChange, type Action } from "./policy.ts";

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
  switch (request.kind) {
    case "read":
      return { kind: "read", paths: request.resolvedPath ? [request.path, request.resolvedPath] : [request.path] };
    case "write":
      return request.requestSandboxBypass ? { kind: "other", name: "write ohne Sandbox" } : { kind: "write", paths: [request.fileName] };
    case "shell":
      return { kind: "shell", command: request.fullCommandText, bypassSandbox: request.requestSandboxBypass };
    default:
      return { kind: "other", name: request.kind };
  }
}

async function sandboxProblem(client: CopilotClient): Promise<string | undefined> {
  const { supported, reason, capabilities } = await client.rpc.sandbox.getHostSupport();
  if (!supported) return `Die Sandbox ist nicht verfügbar: ${reason ?? "kein Grund genannt"}`;
  const shell = capabilities.find((capability) => capability.name === "shell");
  return shell?.supported === false ? `Die Sandbox kann keine Shell ausführen: ${shell.reason ?? "kein Grund genannt"}` : undefined;
}

export class CopilotRuntime implements AgentRuntime {
  readonly id = "copilot";
  readonly #auth: CopilotAuth;

  constructor(auth: CopilotAuth) {
    this.#auth = auth;
  }

  async unavailable(phase: Phase): Promise<string | undefined> {
    if (!mayChange(phase)) return undefined;
    const isolation = isolate();
    const client = new CopilotClient({
      mode: "empty",
      runtime: RuntimeConnection.forSpawnedStdio({ baseDirectory: isolation.home, workingDirectory: isolation.home, env: isolation.env }),
      github: { useLoggedInUser: false },
    });
    try {
      await client.start();
      return await sandboxProblem(client);
    } catch (error) {
      return message(error);
    } finally {
      await client.stop().catch(() => {});
      isolation.dispose();
    }
  }

  async run(task: AgentTask): Promise<AgentResult> {
    const gate = new Gate(task);
    const result = (status: AgentResult["status"], text: string, error?: string): AgentResult =>
      ({ status, text, denials: gate.denials, ...(error === undefined ? {} : { error }) });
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
        tools: { availableTools: new ToolSet().addBuiltIn(mayChange(task.phase) ? [...READ_TOOLS, ...CHANGE_TOOLS] : READ_TOOLS) },
        instructions: { skipCustomInstructions: true },
        ...(content ? { systemMessage: { mode: "append" as const, content } } : {}),
        permissions: {
          sandbox: { enabled: true, allowBypass: false, userPolicy: { network: { allowOutbound: false, allowLocalNetwork: false } } },
          onRequest: async (request) => {
            const reason = await gate.check(toAction(request), "toolCallId" in request ? request.toolCallId : undefined);
            return reason === undefined ? { kind: "approve-once" } : { kind: "reject", feedback: reason };
          },
        },
      });
      if (task.signal?.aborted) return result("aborted", "");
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
      isolation.dispose();
    }
  }
}
