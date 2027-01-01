import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { CopilotAuth } from '@factory/agent-runtime';
import { z } from 'zod';
import { RuleError } from './rule-error.ts';
import { protect, unprotect } from './secret.ts';

export const PROVIDER_KINDS = ['openai', 'anthropic', 'google', 'azure', 'ollama', 'kompatibel'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

const SDK_TYPE = { openai: 'openai', anthropic: 'anthropic', google: 'google', azure: 'azure', ollama: 'openai', kompatibel: 'openai' } as const;
/** Ohne Schlüssel laufen höchstens lokale und selbst betriebene Anbieter. */
const KEYLESS: readonly ProviderKind[] = ['ollama', 'kompatibel'];
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

const baseUrl = z.string().trim().max(500).transform((value, check) => {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.test(url.hostname)))) check.addIssue('Die Adresse muss mit https:// beginnen. http:// geht nur auf diesem Rechner.');
  else if (url.username || url.password || url.search || url.hash) check.addIssue('Die Adresse darf weder Zugangsdaten noch Parameter enthalten.');
  return value.replace(/\/+$/, '');
});

export const providerInput = z.object({
  /** Fehlt bei einem neuen Anbieter. */
  id: z.uuid().nullable(),
  name: z.string().trim().min(1, 'Der Name fehlt.').max(60),
  kind: z.enum(PROVIDER_KINDS, 'Diesen Anbieter gibt es nicht.'),
  baseUrl,
  /** Nur OpenAI und Azure: Responses API statt Chat Completions. */
  responses: z.boolean(),
  models: z.array(z.string().trim().min(1).max(200).regex(/^\S+$/, 'Modellnamen enthalten keine Leerzeichen.')).max(200).transform((all) => [...new Set(all)]),
  /** Leer: der gespeicherte Schlüssel bleibt. */
  apiKey: z.string().trim().max(4000).regex(/^[\x21-\x7e]*$/, 'Der Schlüssel enthält ungültige Zeichen.'),
});
export type ProviderInput = z.infer<typeof providerInput>;
/** Was die Oberfläche sieht. Der Schlüssel verlässt den Server nie. */
export type ProviderView = Omit<ProviderInput, 'id' | 'apiKey'> & { id: string; key: 'gespeichert' | 'fehlt' | 'unlesbar' };

type Entry = Omit<ProviderView, 'key'> & { secret: string | null };
const stored = z.object({
  version: z.literal(1),
  providers: z.array(z.object({ id: z.uuid(), name: z.string(), kind: z.enum(PROVIDER_KINDS), baseUrl: z.string(), responses: z.boolean(), models: z.array(z.string()), secret: z.string().nullable() })),
});

/** Eigene Anbieter der Person (BYOK), nur auf diesem Rechner. Ohne Datei gelten sie bis zum Ende des Prozesses. */
export class Providers {
  readonly #file: string | null;
  #entries: Entry[] = [];
  /** Entschlüsselt, nur im Speicher. */
  readonly #keys = new Map<string, string>();
  #writing: Promise<unknown> = Promise.resolve();

  private constructor(file: string | null) {
    this.#file = file;
  }

  static async load(file: string | null): Promise<Providers> {
    const providers = new Providers(file);
    const text = file && await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (text) providers.#entries = stored.parse(JSON.parse(text)).providers;
    await Promise.all(providers.#entries.map(async ({ id, secret }) => {
      const key = secret && await unprotect(secret).catch(() => null);
      if (key) providers.#keys.set(id, key);
    }));
    return providers;
  }

  list(): ProviderView[] {
    return this.#entries.map(({ secret, ...entry }) => ({ ...entry, key: this.#keys.has(entry.id) ? 'gespeichert' : secret ? 'unlesbar' : 'fehlt' }));
  }

  /** Zugang für die Agentenruntime. */
  access(id: string): Extract<CopilotAuth, { kind: 'provider' }> | null {
    const entry = this.#entries.find((candidate) => candidate.id === id);
    return entry ? this.#access(entry, this.#keys.get(id)) : null;
  }

  #access({ kind, baseUrl: url, responses }: Pick<Entry, 'kind' | 'baseUrl' | 'responses'>, apiKey: string | undefined): Extract<CopilotAuth, { kind: 'provider' }> {
    return { kind: 'provider', type: SDK_TYPE[kind], baseUrl: url, ...(apiKey ? { apiKey } : {}), ...(responses && (SDK_TYPE[kind] === 'openai' || kind === 'azure') ? { wireApi: 'responses' as const } : {}) };
  }

  /** Ein gespeicherter Schlüssel geht nur an die Adresse, für die er eingegeben wurde. */
  #key(input: ProviderInput): string | undefined {
    const before = this.#entries.find((entry) => entry.id === input.id);
    if (input.id && !before) throw new RuleError('Diesen Anbieter gibt es nicht mehr.');
    const key = input.apiKey || (before && this.#keys.get(before.id));
    if (!input.apiKey && key && (before!.baseUrl !== input.baseUrl || before!.kind !== input.kind)) throw new RuleError('Die Adresse ist neu. Gib den Schlüssel bitte noch einmal ein.');
    if (!key && !KEYLESS.includes(input.kind)) throw new RuleError('Für diesen Anbieter fehlt der Schlüssel.');
    return key;
  }

  async save(input: ProviderInput): Promise<string> {
    return this.#change(async () => {
      if (!input.models.length) throw new RuleError('Trag mindestens ein Modell ein.');
      if (this.#entries.some((entry) => entry.id !== input.id && entry.name.toLowerCase() === input.name.toLowerCase())) throw new RuleError(`Einen Anbieter „${input.name}“ gibt es schon.`);
      const key = this.#key(input);
      const { apiKey: _, ...rest } = input;
      const entry: Entry = { ...rest, id: input.id ?? randomUUID(), secret: key ? await protect(key) : null };
      await this.#write(input.id ? this.#entries.map((other) => (other.id === entry.id ? entry : other)) : [...this.#entries, entry]);
      if (key) this.#keys.set(entry.id, key);
      else this.#keys.delete(entry.id);
      return entry.id;
    });
  }

  async remove(id: string): Promise<void> {
    await this.#change(async () => {
      await this.#write(this.#entries.filter((entry) => entry.id !== id));
      this.#keys.delete(id);
    });
  }

  #change<T>(action: () => Promise<T>): Promise<T> {
    const next = this.#writing.then(action);
    this.#writing = next.catch(() => {});
    return next;
  }

  async #write(entries: Entry[]): Promise<void> {
    if (this.#file) {
      await mkdir(dirname(this.#file), { recursive: true });
      await writeFile(`${this.#file}.neu`, `${JSON.stringify({ version: 1, providers: entries }, null, 2)}\n`, { mode: 0o600 });
      await rename(`${this.#file}.neu`, this.#file);
    }
    this.#entries = entries;
  }

  /** Fragt den Anbieter nach seinen Modellen. Prüft damit auch Adresse und Schlüssel. */
  async discover(input: ProviderInput): Promise<string[]> {
    if (input.kind === 'azure') throw new RuleError('Azure nennt seine Bereitstellungen hier nicht. Trag ihre Namen selbst ein.');
    const { type, baseUrl: url, apiKey } = this.#access(input, this.#key(input));
    const target = type === 'anthropic' ? `${url}/v1/models?limit=1000` : type === 'google' ? `${url}/models?pageSize=1000` : `${url}/models`;
    const headers: Record<string, string> = !apiKey ? {} : type === 'anthropic' ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : type === 'google' ? { 'x-goog-api-key': apiKey } : { authorization: `Bearer ${apiKey}` };
    // Eine Weiterleitung könnte den Schlüssel an eine andere Adresse tragen.
    const response = await fetch(target, { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => { throw new RuleError('Der Anbieter antwortet unter dieser Adresse nicht.'); });
    if (response.status === 401 || response.status === 403) throw new RuleError('Der Anbieter lehnt den Schlüssel ab.');
    const answer = response.ok ? z.object({ data: z.array(z.object({ id: z.string() })).optional(), models: z.array(z.object({ name: z.string() })).optional() }).safeParse(await response.json().catch(() => null)) : null;
    if (!answer?.success) throw new RuleError(`Der Anbieter liefert keine Modellliste (Status ${response.status}). Trag die Namen selbst ein.`);
    const names = answer.data.data?.map((entry) => entry.id) ?? answer.data.models?.map((entry) => entry.name.replace(/^models\//, '')) ?? [];
    return [...new Set(names)].sort();
  }
}
