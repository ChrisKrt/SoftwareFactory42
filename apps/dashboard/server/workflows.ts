import { parse } from 'yaml';
import { git } from './git.ts';

export interface WorkflowStep {
  name: string | null;
  uses: string | null;
  run: string | null;
  condition: string | null;
}

export interface WorkflowJob {
  id: string;
  name: string | null;
  needs: string[];
  runsOn: string | null;
  condition: string | null;
  environment: string | null;
  /** Wiederverwendeter Workflow statt eigener Schritte. */
  uses: string | null;
  matrix: { name: string; values: string[] }[];
  steps: WorkflowStep[];
}

export interface Workflow {
  file: string;
  name: string;
  /** Auslöser mit ihren Filtern, zum Beispiel `push` mit `branches: main`. */
  triggers: { event: string; filters: string[] }[];
  jobs: WorkflowJob[];
  /** Grund, warum die Datei sich nicht lesen lässt. */
  error: string | null;
}

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const text = (value: unknown): string | null => (value === undefined || value === null ? null : typeof value === 'object' ? JSON.stringify(value) : String(value));

export async function readWorkflows(root: string): Promise<Workflow[]> {
  const listing = await git(root, ['ls-tree', '-z', '--name-only', '--full-tree', 'HEAD', '.github/workflows/']);
  const files = listing.split('\0').filter((path) => /\.ya?ml$/.test(path));
  return Promise.all(files.map(async (path) => parseWorkflow(path.split('/').at(-1)!, await git(root, ['show', `HEAD:${path}`]))));
}

export function parseWorkflow(file: string, source: string): Workflow {
  const empty: Workflow = { file, name: file, triggers: [], jobs: [], error: null };
  let data: unknown;
  try {
    data = parse(source);
  } catch (error) {
    return { ...empty, error: (error as Error).message.split('\n')[0]! };
  }
  if (!isObject(data) || !isObject(data.jobs)) return { ...empty, error: 'jobs' };
  return { ...empty, name: text(data.name) ?? file, triggers: triggers(data.on), jobs: Object.entries(data.jobs).filter((entry): entry is [string, Raw] => isObject(entry[1])).map(([id, job]) => toJob(id, job)) };
}

function triggers(on: unknown): Workflow['triggers'] {
  if (!isObject(on)) return list(on).map((event) => ({ event: String(event), filters: [] }));
  return Object.entries(on).map(([event, options]) => {
    if (event === 'schedule') return { event, filters: list(options).map((entry) => (isObject(entry) ? text(entry.cron) ?? '' : '')).filter(Boolean) };
    // Eingaben eines manuellen Starts sind keine Filter.
    if (!isObject(options) || event === 'workflow_dispatch' || event === 'workflow_call') return { event, filters: [] };
    return { event, filters: Object.entries(options).map(([name, value]) => `${name}: ${list(value).map(text).join(', ')}`) };
  });
}

function toJob(id: string, job: Raw): WorkflowJob {
  const strategy = isObject(job.strategy) ? job.strategy : {};
  const matrix = isObject(strategy.matrix) ? Object.entries(strategy.matrix) : strategy.matrix ? [['matrix', strategy.matrix] as [string, unknown]] : [];
  return {
    id,
    name: text(job.name),
    needs: list(job.needs).map(String),
    runsOn: list(isObject(job['runs-on']) ? job['runs-on'].labels ?? job['runs-on'].group : job['runs-on']).map(text).join(', ') || null,
    condition: text(job.if),
    environment: text(isObject(job.environment) ? job.environment.name : job.environment),
    uses: text(job.uses),
    matrix: matrix.map(([name, values]) => ({ name, values: list(values).map((value) => (isObject(value) ? Object.values(value).map(text).join(' · ') : text(value) ?? '')) })),
    steps: list(job.steps).filter(isObject).map((step) => ({ name: text(step.name), uses: text(step.uses), run: text(step.run)?.trimEnd() ?? null, condition: text(step.if) })),
  };
}
