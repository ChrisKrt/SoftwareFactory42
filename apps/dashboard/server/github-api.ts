import type { Check } from './backlog.ts';
import { exec } from './exec.ts';

/** Führt `gh` aus. Austauschbar, damit Tests die Anfragen prüfen können. */
export type Gh = (args: readonly string[], input?: string) => Promise<string>;

/** Bei manchen Fehlern steht der Grund nur in der Antwort, nicht in der Meldung von `gh`. */
function detail(stdout: string): string {
  try {
    const { details } = JSON.parse(stdout) as { details?: { message?: string } };
    return details?.message ? ` ${details.message}` : '';
  } catch {
    return '';
  }
}

export const gh: Gh = async (args, input) => {
  const result = await exec('gh', args, { input });
  if (result.code !== 0) throw new Error(`GitHub: ${result.stderr.trim() || result.stdout.trim()}${detail(result.stdout)}`);
  return result.stdout;
};

/** REST-API von GitHub mit der Anmeldung der Person. */
export class GitHubApi {
  readonly #gh: Gh;

  constructor(run: Gh) {
    this.#gh = run;
  }

  async get<T>(path: string): Promise<T> {
    return JSON.parse(await this.#gh(['api', path])) as T;
  }

  async all<T>(path: string): Promise<T[]> {
    const separator = path.includes('?') ? '&' : '?';
    const pages = JSON.parse(await this.#gh(['api', '--paginate', '--slurp', `${path}${separator}per_page=100`])) as T[][];
    return pages.flat();
  }

  async send<T>(method: 'POST' | 'PATCH' | 'PUT', path: string, body: unknown): Promise<T> {
    const text = await this.#gh(['api', '--method', method, path, '--input', '-'], JSON.stringify(body));
    return (text.trim() ? JSON.parse(text) : null) as T;
  }
}

export interface RawCheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string | null;
  app?: { id: number } | null;
}

export function checkState({ status, conclusion }: RawCheckRun): Check['state'] {
  if (status !== 'completed') return 'läuft';
  if (conclusion === 'success') return 'bestanden';
  return conclusion === 'neutral' || conclusion === 'skipped' ? 'neutral' : 'fehlgeschlagen';
}
