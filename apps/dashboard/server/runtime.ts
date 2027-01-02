import { CopilotRuntime, copilotModels, mayChange } from '@factory/agent-runtime';
import type { AgentRuntime as SdkRuntime, Phase as SdkPhase } from '@factory/agent-runtime';
import type { AgentPhase, AgentRuntime, AgentTask } from '@factory/workflow';
import { isAbsolute, relative } from 'node:path';
import type { FactoryConfig } from './config.ts';
import { exec } from './exec.ts';
import type { ModelSource } from './models.ts';

const PHASES: Record<AgentPhase, SdkPhase> = {
  planung: 'planning',
  planreview: 'plan-review',
  // Die Runtime kennt keine eigene Testphase. Dass nur Testdateien entstehen, prüft das Test first Gate.
  tests: 'implementation',
  implementierung: 'implementation',
  review: 'review',
  // Nur lesend: Änderungen an Tickets schlägt die KI vor, das Dashboard prüft und schreibt sie.
  refinement: 'refinement',
  diskussion: 'discussion',
};

/** Kürzt Pfade im Worktree, damit die Person liest, was sie kennt. */
function shorten(input: Record<string, unknown>, worktree: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === 'string' && isAbsolute(value) && !relative(worktree, value).startsWith('..') ? relative(worktree, value).replaceAll('\\', '/') || '.' : value]));
}

/** Was ein Agent in dieser Phase darf, wie es packages/agent-runtime durchsetzt. */
export const agentAccess = (phase: AgentPhase) => ({ writes: mayChange(PHASES[phase]) });

/** Übersetzt zwischen dem Ablauf und @factory/agent-runtime. */
export class SdkAgentRuntime implements AgentRuntime {
  readonly name: string;
  readonly #runtime: SdkRuntime;
  readonly #model: string;

  constructor(runtime: SdkRuntime, model: string, label = model) {
    this.name = `Copilot SDK mit ${label}`;
    this.#runtime = runtime;
    this.#model = model;
  }

  /** Die Implementierung braucht die meisten Rechte; fehlt ihr die Sandbox oder das Modell, soll kein Run beginnen. */
  unavailable(): Promise<string | undefined> {
    return this.#runtime.unavailable('implementation', this.#model);
  }

  async run(task: AgentTask): Promise<unknown> {
    const result = await this.#runtime.run({
      phase: PHASES[task.phase],
      worktree: task.worktree,
      prompt: task.prompt,
      instructions: task.instructions,
      rules: task.rules,
      model: this.#model,
      ...(task.outputSchema ? { schema: task.outputSchema } : {}),
      ...(task.tools ? { tools: task.tools } : {}),
      signal: task.signal,
      approveShell: (command) => task.confirmShell(command),
      onDenial: ({ target, reason }) => task.onDenial?.({ target: shorten({ target }, task.worktree).target as string, reason }),
      ...(task.onEvent ? { onEvent: (event) => task.onEvent?.(event.type === 'tool' ? { ...event, input: shorten(event.input, task.worktree) } : event) } : {}),
    });
    if (result.status === 'completed') return task.outputSchema ? result.data : result.text;
    const denied = result.denials.map((entry) => `${entry.action} ${entry.target}: ${entry.reason}`).join('; ');
    throw new Error(`${task.role}: ${result.error ?? 'abgebrochen'}${denied ? ` Abgelehnt: ${denied}` : ''}`);
  }
}

/** Token der Anmeldung bei `gh`. GitHub Copilot nimmt es an, ein eigener Schlüssel ist nicht nötig. */
async function githubLogin(): Promise<string | undefined> {
  const result = await exec('gh', ['auth', 'token', '--hostname', 'github.com']).catch(() => undefined);
  return result?.code === 0 ? result.stdout.trim() || undefined : undefined;
}

const FUSION: Record<string, string> = { fusion: 'Copilot Fusion', 'fusion:high': 'Copilot Fusion High', 'fusion:max': 'Copilot Fusion Max' };

/** Die Anbindung aus der Konfiguration mit ihren Modellen. Fehlt der Zugang, nennt sie den Grund statt eines Ersatzes. */
export async function createSource(config: FactoryConfig, env: NodeJS.ProcessEnv = process.env, login = githubLogin): Promise<ModelSource> {
  const { runtime, model } = config.agent;
  if (runtime === 'copilot') {
    const token = env.COPILOT_GITHUB_TOKEN || (await login());
    const problem = 'Für GitHub Copilot fehlt die Anmeldung. Führe „gh auth login“ aus und starte das Dashboard neu.';
    return {
      name: 'GitHub Copilot',
      runtime: (id) => (token ? new SdkAgentRuntime(new CopilotRuntime({ kind: 'github', token }), id, FUSION[id] ?? id) : problem),
      list: async () => {
        if (!token) throw new Error(problem);
        return copilotModels(token);
      },
    };
  }
  const apiKey = env.ANTHROPIC_API_KEY;
  return {
    name: 'Claude API',
    runtime: (id) => {
      if (!apiKey) return `Für "runtime": "${runtime}" fehlt ANTHROPIC_API_KEY.`;
      return new SdkAgentRuntime(new CopilotRuntime({ kind: 'provider', type: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey }), id);
    },
    list: async () => [{ id: model, name: model }],
  };
}
