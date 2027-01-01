import { ClaudeRuntime, CopilotRuntime } from '@factory/agent-runtime';
import type { AgentRuntime as SdkRuntime, Phase as SdkPhase } from '@factory/agent-runtime';
import type { AgentPhase, AgentRuntime, AgentTask } from '@factory/workflow';
import type { FactoryConfig } from './config.ts';

const PHASES: Record<AgentPhase, SdkPhase> = {
  planung: 'planning',
  planreview: 'plan-review',
  // Die Runtime kennt keine eigene Testphase. Dass nur Testdateien entstehen, prüft das Test first Gate.
  tests: 'implementation',
  implementierung: 'implementation',
  review: 'review',
};

/** Übersetzt zwischen dem Ablauf und @factory/agent-runtime. */
export class SdkAgentRuntime implements AgentRuntime {
  readonly name: string;
  readonly #runtime: SdkRuntime;
  readonly #model: string;

  constructor(runtime: SdkRuntime, model: string) {
    this.name = `${runtime.id === 'copilot' ? 'Copilot SDK' : 'Claude Agent SDK'} mit ${model}`;
    this.#runtime = runtime;
    this.#model = model;
  }

  /** Die Implementierung braucht die meisten Rechte; fehlt ihr die Sandbox, soll kein Run beginnen. */
  unavailable(): Promise<string | undefined> {
    return this.#runtime.unavailable('implementation');
  }

  async run(task: AgentTask): Promise<unknown> {
    const result = await this.#runtime.run({
      phase: PHASES[task.phase],
      worktree: task.worktree,
      prompt: task.prompt,
      model: this.#model,
      schema: task.outputSchema,
      signal: task.signal,
      approveShell: (command) => task.confirmShell(command),
    });
    if (result.status === 'completed') return result.data;
    const denied = result.denials.map((entry) => `${entry.action} ${entry.target}: ${entry.reason}`).join('; ');
    throw new Error(`${task.role}: ${result.error ?? 'abgebrochen'}${denied ? ` Abgelehnt: ${denied}` : ''}`);
  }
}

/** Liefert die konfigurierte Runtime oder den Grund, warum sie fehlt. Es gibt keinen stillen Ersatz. */
export function createRuntime(config: FactoryConfig, env: NodeJS.ProcessEnv = process.env): AgentRuntime | string {
  const { runtime, model } = config.agent;
  const apiKey = env.ANTHROPIC_API_KEY;
  if (runtime === 'claude') {
    return apiKey ? new SdkAgentRuntime(new ClaudeRuntime({ apiKey }), model) : 'Für das Claude Agent SDK fehlt ANTHROPIC_API_KEY.';
  }
  if (apiKey) return new SdkAgentRuntime(new CopilotRuntime({ kind: 'anthropic', apiKey }), model);
  const token = env.COPILOT_GITHUB_TOKEN;
  if (token) return new SdkAgentRuntime(new CopilotRuntime({ kind: 'github', token }), model);
  return 'Für das Copilot SDK fehlt ANTHROPIC_API_KEY oder COPILOT_GITHUB_TOKEN.';
}
