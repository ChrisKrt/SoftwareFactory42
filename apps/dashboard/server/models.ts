import { CopilotRuntime } from '@factory/agent-runtime';
import type { ModelInfo } from '@factory/agent-runtime';
import type { AgentRuntime } from '@factory/workflow';
import type { FactoryConfig } from './config.ts';
import type { ProviderInput, ProviderView, Providers } from './providers.ts';
import { RuleError } from './rule-error.ts';
import { SdkAgentRuntime } from './runtime.ts';
import type { ModelUse, Settings } from './settings.ts';

/** Anbindung aus factory/factory.config.json, zum Beispiel das Copilot-Abo. */
export interface ModelSource {
  name: string;
  /** Ein Text ist der Grund, warum sie fehlt. */
  runtime(model: string): AgentRuntime | string;
  list(): Promise<ModelInfo[]>;
}

export interface ModelEntry {
  id: string;
  name: string;
  group: string;
  problem: string | null;
}

export interface ModelCatalog {
  models: ModelEntry[];
  /** Grund, warum die Liste der Anbindung fehlt. */
  problem: string | null;
  selection: Record<ModelUse, string>;
  preset: string;
  providers: ProviderView[];
}

export interface ModelsOptions {
  config: FactoryConfig;
  settings: Settings;
  providers: Providers;
  source: ModelSource;
}

const OWN = 'eigen:';
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Welches Modell Chat und Feature-Läufe nutzen. Es gibt keinen stillen Ersatz: Fehlt das gewählte, steht der Grund da. */
export class Models {
  readonly #options: ModelsOptions;
  readonly #runtimes = new Map<string, AgentRuntime | string>();
  #listed: { at: number; models: Promise<ModelInfo[]> } | null = null;

  constructor(options: ModelsOptions) {
    this.#options = options;
  }

  selected(use: ModelUse): string {
    return this.#options.settings.models[use] ?? this.#options.config.agent.model;
  }

  /** Dieselbe Auswahl liefert dieselbe Instanz, bis sich ein Anbieter ändert. */
  runtime(use: ModelUse): AgentRuntime | string {
    const id = this.selected(use);
    const known = this.#runtimes.get(id) ?? this.#create(id);
    this.#runtimes.set(id, known);
    return known;
  }

  #create(id: string): AgentRuntime | string {
    const { source, providers } = this.#options;
    if (!id.startsWith(OWN)) return source.runtime(id);
    const own = this.#own().find((entry) => entry.id === id);
    if (!own) return 'Das gewählte Modell gibt es nicht mehr. Wähle ein anderes.';
    if (own.problem) return `${own.group}: ${own.problem}`;
    const [provider, model] = split(id);
    return new SdkAgentRuntime(new CopilotRuntime(providers.access(provider)!), model, `${model} (${own.group})`);
  }

  #own(): ModelEntry[] {
    return this.#options.providers.list().flatMap(({ id, name, models, key }) => models.map((model) => ({ id: `${OWN}${id}/${model}`, name: model, group: name, problem: key === 'unlesbar' ? 'Schlüssel nicht lesbar, bitte neu eingeben' : null })));
  }

  async catalog(refresh = false): Promise<ModelCatalog> {
    const { source, providers, config } = this.#options;
    if (refresh || !this.#listed || Date.now() - this.#listed.at > 10 * 60_000) this.#listed = { at: Date.now(), models: source.list() };
    const listed = this.#listed;
    let problem: string | null = null;
    const models = await listed.models.catch((error: unknown) => {
      if (this.#listed === listed) this.#listed = null;
      problem = message(error);
      return [];
    });
    return {
      models: [...models.map((entry) => ({ id: entry.id, name: entry.name, group: source.name, problem: entry.problem ?? null })), ...this.#own()],
      problem,
      selection: { chat: this.selected('chat'), lauf: this.selected('lauf') },
      preset: config.agent.model,
      providers: providers.list(),
    };
  }

  /** Gilt ab der nächsten Antwort und dem nächsten Run. Laufendes behält sein Modell. */
  async select(use: ModelUse, id: string): Promise<void> {
    const { settings, config } = this.#options;
    if (id !== config.agent.model) {
      const entry = (await this.catalog()).models.find((candidate) => candidate.id === id);
      if (!entry) throw new RuleError('Dieses Modell gibt es nicht.');
      if (entry.problem) throw new RuleError(`${entry.name}: ${entry.problem}`);
    }
    await settings.setModel(use, id === config.agent.model ? null : id);
  }

  async saveProvider(input: ProviderInput): Promise<void> {
    if (input.id) this.#unused(input.id, input.models);
    await this.#options.providers.save(input);
    this.#runtimes.clear();
  }

  async removeProvider(id: string): Promise<void> {
    this.#unused(id, []);
    await this.#options.providers.remove(id);
    this.#runtimes.clear();
  }

  discover(input: ProviderInput): Promise<string[]> {
    return this.#options.providers.discover(input);
  }

  #unused(provider: string, remaining: readonly string[]): void {
    for (const use of ['chat', 'lauf'] as const) {
      const id = this.selected(use);
      if (!id.startsWith(`${OWN}${provider}/`) || remaining.includes(split(id)[1])) continue;
      throw new RuleError(`${split(id)[1]} ist noch für ${use === 'chat' ? 'den Chat' : 'Feature-Läufe'} gewählt. Wähle dort zuerst ein anderes Modell.`);
    }
  }
}

function split(id: string): [string, string] {
  const [provider = '', ...model] = id.slice(OWN.length).split('/');
  return [provider, model.join('/')];
}
