import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { AgentResult, AgentRuntime, AgentTask, Phase } from "./contract.ts";
import { isolate, message, projectInstructions } from "./isolation.ts";
import { Gate, mayChange, type Action } from "./policy.ts";

export interface ClaudeAuth {
  apiKey: string;
  baseUrl?: string;
}

const READ_TOOLS = ["Read", "Glob", "Grep"];
const CHANGE_TOOLS = ["Edit", "Write", "Bash"];

export function toAction(tool: string, input: Record<string, unknown>): Action {
  const text = (name: string) => (typeof input[name] === "string" ? input[name] : undefined);
  const file = text("file_path");
  switch (tool) {
    case "Read":
      return file ? { kind: "read", paths: [file] } : { kind: "other", name: tool };
    case "Edit":
    case "Write":
      return file ? { kind: "write", paths: [file] } : { kind: "other", name: tool };
    case "Glob":
    case "Grep": {
      const base = text("path") ?? ".";
      // Auch ein Suchmuster wie "../**" oder "/etc/*" kann den Worktree verlassen.
      const pattern = text(tool === "Glob" ? "pattern" : "glob");
      const paths = [base];
      if (pattern && (path.isAbsolute(pattern) || /(^|[\\/{,])\.\.([\\/},]|$)/.test(pattern))) paths.push(path.resolve(path.parse(process.cwd()).root));
      return { kind: "read", paths };
    }
    case "Bash":
      return { kind: "shell", command: text("command") ?? "", bypassSandbox: input["dangerouslyDisableSandbox"] === true };
    default:
      return { kind: "other", name: tool };
  }
}

export class ClaudeRuntime implements AgentRuntime {
  readonly id = "claude";
  readonly #auth: ClaudeAuth;

  constructor(auth: ClaudeAuth) {
    this.#auth = auth;
  }

  async unavailable(phase: Phase): Promise<string | undefined> {
    if (!mayChange(phase)) return undefined;
    if (process.platform === "win32") {
      return "Die Shell-Sandbox des Claude Agent SDK gibt es unter Windows nur in WSL2. Für die Implementierung bitte das Copilot SDK oder WSL2 verwenden.";
    }
    if (process.platform === "linux") {
      const missing = [["bwrap", "--version"], ["socat", "-V"]].filter(([command, flag]) => spawnSync(command!, [flag!]).error).map(([command]) => command);
      if (missing.length > 0) return `Für die Sandbox fehlen: ${missing.join(", ")}`;
    }
    return undefined;
  }

  async run(task: AgentTask): Promise<AgentResult> {
    const gate = new Gate(task);
    const result = (status: AgentResult["status"], text: string, error?: string): AgentResult =>
      ({ status, text, denials: gate.denials, ...(error === undefined ? {} : { error }) });
    if (task.signal?.aborted) return result("aborted", "");
    const change = mayChange(task.phase);
    const problem = await this.unavailable(task.phase);
    if (problem !== undefined) return result("failed", "", problem);

    const isolation = isolate();
    const abortController = new AbortController();
    const onAbort = () => abortController.abort();
    task.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const append = projectInstructions(task.worktree);
      const messages = query({
        prompt: task.prompt,
        options: {
          abortController,
          cwd: task.worktree,
          model: task.model,
          systemPrompt: { type: "preset", preset: "claude_code", ...(append ? { append } : {}) },
          tools: change ? [...READ_TOOLS, ...CHANGE_TOOLS] : READ_TOOLS,
          ...(task.schema ? { outputFormat: { type: "json_schema" as const, schema: task.schema } } : {}),
          // Dateien im Repository dürfen weder Hooks noch Freigaben mitbringen.
          settingSources: [],
          persistSession: false,
          permissionMode: "default",
          env: {
            ...isolation.env,
            CLAUDE_CONFIG_DIR: path.join(isolation.home, ".claude"),
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
            // Ein falscher Schlüssel soll nach Sekunden auffallen, nicht nach Minuten.
            CLAUDE_CODE_MAX_RETRIES: "4",
            ANTHROPIC_API_KEY: this.#auth.apiKey,
            ...(this.#auth.baseUrl ? { ANTHROPIC_BASE_URL: this.#auth.baseUrl } : {}),
          },
          ...(change
            ? {
                sandbox: {
                  enabled: true,
                  failIfUnavailable: true,
                  allowUnsandboxedCommands: false,
                  autoAllowBashIfSandboxed: false,
                  network: { allowedDomains: [], strictAllowlist: true },
                  // Der Agent braucht den Schlüssel, seine Shell-Befehle nicht.
                  credentials: { envVars: [{ name: "ANTHROPIC_API_KEY", mode: "deny" }] },
                  filesystem: { denyRead: [homedir()], allowRead: [task.worktree] },
                },
              }
            : {}),
          // Der Hook sieht jeden Aufruf, auch solche, die das SDK selbst erlauben würde.
          hooks: {
            PreToolUse: [{
              onFailure: "block",
              hooks: [async (input) => {
                if (input.hook_event_name !== "PreToolUse") return {};
                // Internes Werkzeug des SDK, das nur das Ergebnis nach task.schema entgegennimmt.
                if (task.schema && input.tool_name === "StructuredOutput") return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" } };
                const action = toAction(input.tool_name, input.tool_input as Record<string, unknown>);
                // Die Person wird in canUseTool gefragt, weil Hooks ein Zeitlimit haben.
                if (action.kind === "shell" && change && !action.bypassSandbox) {
                  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" } };
                }
                const reason = await gate.check(action);
                return {
                  hookSpecificOutput: {
                    hookEventName: "PreToolUse",
                    ...(reason === undefined
                      ? { permissionDecision: "allow" }
                      : { permissionDecision: "deny", permissionDecisionReason: reason }),
                  },
                };
              }],
            }],
          },
          canUseTool: async (tool, input, { toolUseID }) => {
            const reason = await gate.check(toAction(tool, input), toolUseID);
            return reason === undefined ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: reason };
          },
        },
      });
      for await (const event of messages) {
        if (event.type !== "result") continue;
        if (task.signal?.aborted) return result("aborted", "");
        if (event.subtype !== "success") return result("failed", "", event.errors.join("\n") || event.subtype);
        if (event.is_error) return result("failed", "", event.result);
        if (!task.schema) return result("completed", event.result);
        if (event.structured_output === undefined) return result("failed", "", "Der Agent hat kein Ergebnis nach Schema geliefert.");
        return { ...result("completed", event.result), data: event.structured_output };
      }
      return task.signal?.aborted ? result("aborted", "") : result("failed", "", "Der Agent hat kein Ergebnis geliefert.");
    } catch (error) {
      return task.signal?.aborted ? result("aborted", "") : result("failed", "", message(error));
    } finally {
      task.signal?.removeEventListener("abort", onAbort);
      abortController.abort();
      isolation.dispose();
    }
  }
}
