# Agentenruntime

Ein Auftrag, zwei austauschbare SDKs. Aufrufer kennen nur `AgentRuntime` aus [`src/contract.ts`](src/contract.ts).

```ts
import { CopilotRuntime, ClaudeRuntime } from "@factory/agent-runtime";

const runtime = new CopilotRuntime({ kind: "github", token });          // Voreinstellung: Modelle aus dem Copilot-Abo
// const runtime = new ClaudeRuntime({ apiKey });                       // Claude API über das Claude Agent SDK
// Eigener Anbieter über das Copilot SDK: openai (auch Ollama), azure, anthropic oder google
// const runtime = new CopilotRuntime({ kind: "provider", type: "anthropic", baseUrl: "https://api.anthropic.com", apiKey });

const result = await runtime.run({ phase: "review", worktree, prompt, model: "fusion" });
```

| | Copilot SDK | Claude Agent SDK |
| --- | --- | --- |
| Planung, Planreview, Review, Refinement, Diskussion (nur lesend) | Linux, macOS, Windows | Linux, macOS, Windows |
| Implementierung | Linux, macOS, Windows 11 ab Build 26200 (geprüft auf ARM64); Windows Server 2025 hat keine Sandbox | Linux, macOS, WSL2; unter Windows bricht der Lauf ab |

- `runtime.unavailable(phase)` sagt vor dem Start, ob und warum eine Phase auf diesem Rechner nicht laufen darf. `run` prüft das selbst noch einmal. Bei `kind: "github"` prüft `unavailable(phase, model)` auch Anmeldung und Modell.
- Modellnamen unterscheiden sich: GitHub Copilot schreibt `claude-sonnet-5.6`, die Claude API `claude-sonnet-5-6`.
- `fusion`, `fusion:high` und `fusion:max` sind die Stufen von Copilot Fusion. `copilotModels(token)` liefert sie mit den übrigen Modellen des Kontos, gesperrte mit Grund.
- Mit `schema` prüft das Copilot SDK jedes Ergebnis und lässt es höchstens zweimal berichtigen. Erzwingt der Anbieter das Schema nicht, steht es im Auftrag.
- `onEvent` meldet Text und Werkzeugaufrufe, während der Agent arbeitet, bei beiden SDKs in derselben Form.
- Rechte pro Phase stehen in `src/policy.ts`. Unbekannte Werkzeuge werden abgelehnt, jeder Shell-Befehl braucht `approveShell`.
- Git- und Agentenkonfiguration (`.git`, `.claude`, `.vscode`, `.mcp.json` und weitere, Liste in `src/policy.ts`) darf kein Agent ändern, denn sie wird später außerhalb der Sandbox ausgewertet. Legt ein Shell-Befehl sie neu an, scheitert der Run.
- `runSandboxed({ command, worktree })` führt Testläufe der Factory in derselben Sandbox aus, ohne Modell. Ohne wirksame Sandbox läuft nichts.
- Agenten erhalten eine gefilterte Umgebung und ein leeres Benutzerverzeichnis. Persönliche Einstellungen, `GH_TOKEN` und API-Schlüssel erreichen Shell-Befehle nicht.
- Projektregeln kommen aus `AGENTS.md` im Worktree. MCP-Server und Skills des Repositories werden noch nicht geladen.
- Die Tests starten beide echten SDKs gegen einen lokalen Modellersatz. Sie brauchen keinen Schlüssel, unter Linux aber `bubblewrap`, `socat` und einen Benutzer ohne root.
- `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` nicht setzen: Mit SDK 0.3.358 konnten Befehle dann außerhalb des Worktrees schreiben.
