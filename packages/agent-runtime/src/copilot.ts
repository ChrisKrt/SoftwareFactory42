import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { CopilotClient, RuntimeConnection, ToolSet, defineTool } from "@microsoft/copilot-sdk";
import type { CopilotSession, PermissionRequest, SandboxConfig, SessionEvent } from "@microsoft/copilot-sdk";
import type { AgentEvent, AgentResult, AgentRuntime, AgentTask, Phase } from "./contract.ts";
import { isolate, message, type Isolation } from "./isolation.ts";
import { accountModels, enforcesSchema, fusionTier, type ModelInfo } from "./models.ts";
import { Gate, mayChange, protectedPaths, type Action } from "./policy.ts";
import { rulesProblem } from "./rules.ts";
import { correction, parseData, withSchema } from "./structured.ts";

export type CopilotAuth =
  /** Eigener Anbieter mit eigenem Schlüssel (BYOK), ohne Copilot-Abo. Lokale Anbieter brauchen keinen Schlüssel. */
  | { kind: "provider"; type: "openai" | "azure" | "anthropic" | "google"; baseUrl: string; apiKey?: string; wireApi?: "completions" | "responses" }
  /** Modelle aus dem Copilot-Abo der angemeldeten Person. */
  | { kind: "github"; token: string };

const PROVIDER = "eigener";
/** So oft darf ein Modell eine Antwort berichtigen, die nicht zum Schema passt. */
const CORRECTIONS = 2;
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
    case "custom-tool":
      return { kind: "lookup", name: request.toolName };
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
    case "assistant.message":
      return event.data.model ? { type: "model", model: event.data.model } : undefined;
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
export async function accountProblem(client: Pick<CopilotClient, "getAuthStatus"> & Parameters<typeof accountModels>[0], model?: string): Promise<string | undefined> {
  const { isAuthenticated, statusMessage } = await client.getAuthStatus();
  if (!isAuthenticated) return `GitHub Copilot nimmt die Anmeldung nicht an: ${statusMessage ?? "kein Grund genannt"}`;
  const models = await accountModels(client);
  const chosen = models.find((entry) => entry.id === model);
  if (model === undefined || (chosen && !chosen.problem)) return undefined;
  const usable = models.filter((entry) => !entry.problem).map((entry) => entry.id);
  return `Das Modell ${model} ist für dieses Copilot-Konto nicht verfügbar${chosen ? ` (${chosen.problem})` : ""}. Verfügbar: ${usable.join(", ") || "keines"}`;
}

/** Fragt GitHub nach den Modellen des Kontos. Verbraucht kein Kontingent. */
export async function copilotModels(token: string): Promise<ModelInfo[]> {
  const isolation = isolate();
  const client = connect({ kind: "github", token }, isolation);
  try {
    await client.start();
    return await accountModels(client);
  } finally {
    await client.stop().catch(() => {});
    await isolation.dispose();
  }
}

/** Eigener Prozess: nur so lässt sich die Umgebung begrenzen, die Shell-Befehle erben. */
function connect(auth: CopilotAuth, { home, env }: Isolation, workingDirectory = home): CopilotClient {
  return new CopilotClient({
    mode: "empty",
    runtime: RuntimeConnection.forSpawnedStdio({ baseDirectory: home, workingDirectory, env }),
    github: { useLoggedInUser: false, ...(auth.kind === "github" ? { token: auth.token } : {}) },
    observability: { logLevel: "error" },
  });
}

/** Modell und Anbieter einer Sitzung. Mit eigenem Anbieter geht nichts an GitHub Copilot. */
function inference(auth: CopilotAuth, model: string) {
  if (auth.kind === "github") {
    const tier = fusionTier(model);
    return tier ? { model: "fusion", github: { capi: { fusionTier: tier } } } : { model };
  }
  const { type, baseUrl, apiKey, wireApi } = auth;
  return {
    model: `${PROVIDER}/${model}`,
    github: { capi: { enabled: false } },
    inference: {
      providers: [{ name: PROVIDER, type, baseUrl, ...(apiKey ? { apiKey } : {}), ...(wireApi ? { wireApi } : {}) }],
      models: [{ provider: PROVIDER, id: model }],
    },
  };
}

export class CopilotRuntime implements AgentRuntime {
  readonly #auth: CopilotAuth;

  constructor(auth: CopilotAuth) {
    this.#auth = auth;
  }

  async unavailable(phase: Phase, model?: string): Promise<string | undefined> {
    const problem = rulesProblem();
    if (problem !== undefined) return `Die Rechteprüfung ist nicht einsatzbereit: ${problem}`;
    const auth = this.#auth;
    if (!mayChange(phase) && auth.kind !== "github") return undefined;
    const isolation = isolate();
    const client = connect(auth, isolation);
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
    const invalid = rulesProblem(task.rules);
    if (invalid !== undefined) return { status: "failed", text: "", denials: [], error: `Die Rechteprüfung ist nicht einsatzbereit: ${invalid}` };
    const gate = new Gate(task);
    const result = gate.result.bind(gate);
    if (task.signal?.aborted) return result("aborted", "");

    const isolation = isolate();
    const auth = this.#auth;
    const lookups = task.tools ?? [];
    const client = connect(auth, isolation, task.worktree);
    let session: CopilotSession | undefined;
    const onAbort = () => void (session ? session.abort() : client.forceStop()).catch(() => {});
    task.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await client.start();
      const problem = mayChange(task.phase) ? await sandboxProblem(client) : undefined;
      if (problem !== undefined) return result("failed", "", problem);
      session = await client.createSession({
        ...inference(auth, task.model),
        workingDirectory: task.worktree,
        ...(task.onEvent ? { events: { streaming: true } } : {}),
        tools: {
          availableTools: lookups.reduce((set, { name }) => set.addCustom(name), new ToolSet().addBuiltIn(mayChange(task.phase) ? [...READ_TOOLS, ...CHANGE_TOOLS] : READ_TOOLS)),
          definitions: lookups.map(({ name, description, parameters, run }) => defineTool(name, { description, parameters, handler: (input) => run(input) })),
        },
        instructions: { skipCustomInstructions: true },
        ...(task.instructions ? { systemMessage: { mode: "append" as const, content: task.instructions } } : {}),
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
      const { schema } = task;
      const enforced = schema && (auth.kind === "github" ? enforcesSchema(task.model) : auth.type === "anthropic");
      let prompt = schema && !enforced ? withSchema(task.prompt, schema) : task.prompt;
      for (let attempt = 0; ; attempt++) {
        const answer = await session.sendAndWait({ prompt, ...(enforced ? { responseSchema: schema } : {}) }, NO_TIMEOUT);
        if (task.signal?.aborted) return result("aborted", "");
        if (!answer) return result("failed", "", "Der Agent hat keine Antwort geliefert.");
        const text = answer.data.content;
        if (!schema) return result("completed", text);
        const parsed = parseData(text, schema);
        if ("data" in parsed) return { ...result("completed", text), data: parsed.data };
        if (attempt === CORRECTIONS) return result("failed", text, `Das Ergebnis passt auch nach ${CORRECTIONS} Korrekturen nicht zum Schema: ${parsed.problem}`);
        prompt = correction(parsed.problem);
      }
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
