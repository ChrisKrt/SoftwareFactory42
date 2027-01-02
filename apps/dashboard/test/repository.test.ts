import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Fastify from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { git } from '../server/git.ts';
import type { Harness } from '../server/harness.ts';
import type { CommitDetail, History } from '../server/history.ts';
import { addRepositoryRoutes } from '../server/repository-routes.ts';
import { parseWorkflow } from '../server/workflows.ts';
import { layoutCommits } from '../web/src/lanes.ts';
import { layoutJobs } from '../web/src/pipeline-layout.ts';

const app = Fastify();
let folder: string;
let root: string;
const write = async (path: string, text: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); };
const commit = async (...message: string[]) => { await git(root, ['add', '--all']); await git(root, ['commit', '--quiet', ...message.flatMap((part) => ['-m', part])]); };
const get = async <T>(url: string) => { const response = await app.inject({ url }); return { status: response.statusCode, body: response.json<T>() }; };

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'factory-repository-'));
  root = join(folder, 'checkout');
  const origin = join(folder, 'origin.git');
  await mkdir(root);
  await git(folder, ['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  await git(root, ['init', '--quiet', '--initial-branch=main']);
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) await git(root, ['config', key!, value!]);
  await git(root, ['remote', 'add', 'origin', origin]);
  await write('AGENTS.md', '# Regeln\n');
  await write('docs/AGENTS.md', '# Nur für docs\n');
  await write('.github/skills/pruefen/SKILL.md', '---\nname: pruefen\ndescription: "Prüft Code"\n---\n\nInhalt\n');
  await write('.github/skills/pruefen/scripts/run.sh', 'echo ok\n');
  await write('.github/hooks/start.json', '{}\n');
  await write('factory/factory.config.json', '{}\n');
  await write('factory.config.json', '{}\n');
  await write('src/geheim.ts', 'export {};\n');
  await commit('chore: Anfang');
  await git(root, ['push', '--quiet', 'origin', 'main']);
  await git(root, ['switch', '--quiet', '-c', 'seite']);
  await write('seite.txt', 'a\n');
  await commit('feat(#7): Seite');
  await git(root, ['switch', '--quiet', 'main']);
  await git(root, ['merge', '--quiet', '--no-ff', '-m', 'Merge', '-m', 'chore: kein Trailer', 'seite']);
  await write('Übergröße.txt', 'eins\nzwei\n');
  await commit('feat(#12): Suche', 'Beschreibung', '- task(#12.1): Index anlegen', 'Co-authored-by: Jemand <jemand@example.invalid>');
  // Nicht eingecheckt: darf nirgends auftauchen.
  await write('.claude/settings.json', '{}\n');
  addRepositoryRoutes(app, root);
});
afterAll(async () => { await app.close(); await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('zeigt den eingecheckten Harness und was die Factory davon lädt', async () => {
  const { body } = await get<Harness>('/api/harness');
  expect(body.files.map(({ path, kind, used }) => [path, kind, used])).toEqual([
    ['.github/hooks/start.json', 'hook', false],
    ['.github/skills/pruefen/SKILL.md', 'skill', false],
    ['AGENTS.md', 'instructions', true],
    ['docs/AGENTS.md', 'instructions', false],
    ['factory/factory.config.json', 'settings', true],
  ]);
  expect(body.files[1]).toMatchObject({ name: 'pruefen', description: 'Prüft Code', attachments: ['.github/skills/pruefen/scripts/run.sh'] });
  expect(body.agents.filter((agent) => agent.writes).map((agent) => agent.id)).toEqual(['tests', 'implementierung']);
  expect(body.agents.filter((agent) => agent.phase === 'review')).toHaveLength(12);
});

test('gibt nur Dateien des Harness heraus', async () => {
  const file = (path: string) => get<{ text: string }>(`/api/harness/file?path=${encodeURIComponent(path)}`);
  expect((await file('AGENTS.md')).body.text).toBe('# Regeln');
  expect((await file('.github/skills/pruefen/scripts/run.sh')).body.text).toBe('echo ok');
  for (const path of ['src/geheim.ts', '../origin.git/HEAD', '.claude/settings.json', '']) expect((await file(path)).status).toBe(404);
});

test('liest main mit Abstand zu GitHub', async () => {
  const { body } = await get<History>('/api/git?limit=3');
  expect(body).toMatchObject({ branch: 'main', total: 4, ahead: 3, behind: 0 });
  expect(body.commits.map((entry) => entry.subject)).toEqual(['feat(#12): Suche', 'Merge', 'feat(#7): Seite']);
});

test('zeigt Beschreibung, Trailer ohne Adresse und Änderungen eines Commits', async () => {
  const [latest, merge] = (await get<History>('/api/git')).body.commits;
  const { body } = await get<CommitDetail>(`/api/git/${latest!.hash}`);
  expect(body).toMatchObject({ body: 'Beschreibung\n\n- task(#12.1): Index anlegen', trailers: ['Co-authored-by: Jemand'] });
  expect(body.files).toEqual([{ path: 'Übergröße.txt', added: 2, deleted: 0, patch: '@@ -0,0 +1,2 @@\n+eins\n+zwei' }]);
  const merged = (await get<CommitDetail>(`/api/git/${merge!.hash}`)).body;
  expect(merged).toMatchObject({ body: 'chore: kein Trailer', trailers: [], files: [{ path: 'seite.txt', added: 1 }] });
  for (const hash of ['main', '--help', 'f'.repeat(40)]) expect((await get(`/api/git/${hash}`)).status).toBe(404);
});

test('liest Auslöser, Jobs und Matrix aus einem Workflow', () => {
  const workflow = parseWorkflow('ci.yml', `
name: CI
on:
  push: { branches: [main, 'v*'] }
  schedule: [{ cron: '0 3 * * *' }]
  workflow_dispatch:
jobs:
  build:
    runs-on: [self-hosted, linux]
    strategy: { matrix: { os: [a, b] } }
    steps: [{ uses: actions/checkout@v4 }, { name: Test, run: npm test, if: always() }]
  deploy:
    needs: build
    environment: { name: produktion }
    uses: ./.github/workflows/deploy.yml
`);
  expect(workflow.triggers).toEqual([{ event: 'push', filters: ['branches: main, v*'] }, { event: 'schedule', filters: ['0 3 * * *'] }, { event: 'workflow_dispatch', filters: [] }]);
  expect(workflow.jobs[0]).toMatchObject({ runsOn: 'self-hosted, linux', matrix: [{ name: 'os', values: ['a', 'b'] }], steps: [{ uses: 'actions/checkout@v4' }, { name: 'Test', run: 'npm test', condition: 'always()' }] });
  expect(workflow.jobs[1]).toMatchObject({ needs: ['build'], environment: 'produktion', uses: './.github/workflows/deploy.yml', steps: [] });
  expect(parseWorkflow('x.yml', 'on: push').error).toBe('jobs');
  expect(parseWorkflow('x.yml', 'a: [').error).toBeTruthy();
});

test('ordnet Jobs nach Abhängigkeiten und lässt doppelte Kanten weg', () => {
  const job = (id: string, ...needs: string[]) => ({ id, needs });
  const { columns, edges } = layoutJobs([job('release', 'build', 'test', 'lint'), job('build'), job('lint'), job('test', 'build')]);
  expect(columns.map((column) => column.map((entry) => entry.id))).toEqual([['build', 'lint'], ['test'], ['release']]);
  expect(edges).toEqual([{ from: 'test', to: 'release' }, { from: 'lint', to: 'release' }, { from: 'build', to: 'test' }]);
  expect(layoutJobs([job('a', 'b'), job('b', 'a')]).columns.flat()).toHaveLength(2);
});

test('hält main im Graphen gerade und führt Seitenzweige daneben', () => {
  const { rows, width } = layoutCommits([{ hash: 'm', parents: ['a', 's'] }, { hash: 's', parents: ['a'] }, { hash: 'a', parents: [] }]);
  expect(width).toBe(2);
  expect(rows.map((row) => row.column)).toEqual([0, 1, 0]);
  expect(rows[0]!.below).toEqual([{ from: 0, to: 0 }, { from: 0, to: 1 }]);
  expect(rows[2]!.above).toEqual([{ from: 0, to: 0 }, { from: 1, to: 0 }]);
});
