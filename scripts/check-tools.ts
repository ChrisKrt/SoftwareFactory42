import { appendFileSync, readFileSync } from 'node:fs';
import { toolState } from '../packages/workflow/src/tool-versions.ts';
import type { Release } from '../packages/workflow/src/tool-versions.ts';

/** Meldet veraltetes Node oder npm. Aufruf: check-tools.ts [Node-Version] [npm-Version], ohne Angabe die festgelegten. */
const root = new URL('../', import.meta.url);
const text = (path: string) => readFileSync(new URL(path, root), 'utf8');

async function json<T>(url: string, accept = 'application/json'): Promise<T> {
  const response = await fetch(url, { headers: { accept }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url} antwortet mit ${response.status}.`);
  return (await response.json()) as T;
}

const [node = text('.node-version').trim(), npm = (JSON.parse(text('package.json')) as { packageManager: string }).packageManager.replace(/^npm@/, '')] = process.argv.slice(2);
const nodes = await json<{ version: string; security: boolean }[]>('https://nodejs.org/dist/index.json');
const npms = await json<{ versions: Record<string, unknown> }>('https://registry.npmjs.org/npm', 'application/vnd.npm.install-v1+json');

const tools: [string, string, Release[]][] = [
  ['Node', node, nodes.map(({ version, security }) => ({ version: version.slice(1), security }))],
  ['npm', npm, Object.keys(npms.versions).map((version) => ({ version }))],
];
for (const [name, pinned, releases] of tools) {
  const { update, security, major } = toolState(pinned, releases);
  const lines = [update
    ? `✗ ${name} ${pinned} ist veraltet, aktuell ist ${update}${security ? ' (mit Sicherheitsupdate)' : ''}.`
    : `✓ ${name} ${pinned} ist in seiner Hauptversion aktuell.`];
  if (major) lines.push(`  Es gibt ${name} ${major}. Der Wechsel der Hauptversion ist eine eigene Entscheidung.`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n\n`);
  if (update) process.exitCode = 1;
}
