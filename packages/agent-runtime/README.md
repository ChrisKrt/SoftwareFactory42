# Agentenruntime

Ein Auftrag, zwei austauschbare SDKs. Aufrufer kennen nur `AgentRuntime` aus [`src/contract.ts`](src/contract.ts).

```ts
import { CopilotRuntime, ClaudeRuntime } from "@factory/agent-runtime";

const runtime = new CopilotRuntime({ kind: "anthropic", apiKey });   // Claude über das Copilot SDK
// const runtime = new CopilotRuntime({ kind: "github", token });    // Modelle aus dem Copilot-Abo
// const runtime = new ClaudeRuntime({ apiKey });                    // Claude Agent SDK

const result = await runtime.run({ phase: "review", worktree, prompt, model: "claude-opus-5-6" });
```

| | Copilot SDK | Claude Agent SDK |
| --- | --- | --- |
| Planung, Planreview, Review (nur lesend) | Linux, macOS, Windows | Linux, macOS, Windows |
| Implementierung | Linux, macOS; Windows nur mit einem aktuellen Windows 11, das die Sandbox unterstützt (noch nicht belegt) | Linux, macOS, WSL2; unter Windows bricht der Lauf ab |

- `runtime.unavailable(phase)` sagt vor dem Start, ob und warum eine Phase auf diesem Rechner nicht laufen darf. `run` prüft das selbst noch einmal.
- Rechte pro Phase stehen in `src/policy.ts`. Unbekannte Werkzeuge werden abgelehnt, jeder Shell-Befehl braucht `approveShell`.
- Agenten erhalten eine gefilterte Umgebung und ein leeres Benutzerverzeichnis. Persönliche Einstellungen, `GH_TOKEN` und API-Schlüssel erreichen Shell-Befehle nicht.
- Projektregeln kommen aus `AGENTS.md` im Worktree. MCP-Server und Skills des Repositories werden noch nicht geladen.
- Die Tests starten beide echten SDKs gegen einen lokalen Modellersatz. Sie brauchen keinen Schlüssel, unter Linux aber `bubblewrap`, `socat` und einen Benutzer ohne root.
- `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` nicht setzen: Mit SDK 0.3.358 konnten Befehle dann außerhalb des Worktrees schreiben.
