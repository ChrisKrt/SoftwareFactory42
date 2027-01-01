import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { AgentTask as SdkTask, AgentResult } from '@factory/agent-runtime';
import { loadConfig } from '../server/config.ts';
import type { FactoryConfig } from '../server/config.ts';
import { AppSubmitter, GitHubBacklog } from '../server/github.ts';
import { parseJUnit } from '../server/junit.ts';
import { SdkAgentRuntime, createSource } from '../server/runtime.ts';
import { Specification } from '../server/spec.ts';

const root = join(import.meta.dirname, '../../..');
const config: FactoryConfig = { ...(await loadConfig(root)), repository: { owner: 'o', name: 'r' }, project: { owner: 'o', ownerType: 'user', number: 3, statusField: 'Status', sprintField: 'Sprint' } };

describe('GitHub', () => {
  const issue = (number: number, extra = {}) => ({ id: number * 100, number, title: `T${number}`, body: null, html_url: 'u', state: 'open', labels: [], assignees: [], ...extra });
  const fields = [
    { id: 11, name: 'Status', data_type: 'single_select', options: [{ id: 's1', name: { raw: 'Backlog' } }, { id: 's2', name: { raw: 'Ready' } }] },
    { id: 12, name: 'Sprint', data_type: 'iteration', configuration: { iterations: [{ id: 'i1', title: { raw: 'Sprint 1' } }] } },
  ];
  function fake() {
    const sent: { path: string; body: unknown }[] = [];
    const backlog = new GitHubBacklog(config, async (args, input) => {
      const path = args.find((arg) => /^(repos|users|user|graphql)\b/.test(arg))!;
      if (input && path !== 'graphql') {
        sent.push({ path: `${args[args.indexOf('--method') + 1]} ${path}`, body: JSON.parse(input) });
        return JSON.stringify(path.endsWith('/items') ? { id: 78 } : issue(5));
      }
      if (path.includes('/fields')) return JSON.stringify([fields]);
      if (path.includes('/items')) return JSON.stringify([[
        { id: 77, content_type: 'Issue', content: { number: 1, repository_url: 'https://api.github.com/repos/O/R' }, fields: [{ id: 11, value: { name: { raw: 'Ready' } } }, { id: 12, value: { title: { raw: 'Sprint 1' } } }] },
        { id: 79, content_type: 'Issue', content: { number: 2, repository_url: 'https://api.github.com/repos/o/anderes' }, fields: [{ id: 11, value: { name: { raw: 'Ready' } } }] },
      ]]);
      if (path.endsWith('/issue-types')) return JSON.stringify([{ name: 'Bug' }, { name: 'Feature' }, { name: 'Task' }]);
      if (path.includes('/issues?')) return JSON.stringify([[issue(1, { type: { name: 'Feature' } })], [
        issue(2, { labels: [{ name: 'user story' }], parent_issue_url: 'https://api.github.com/repos/o/r/issues/1' }), issue(3, { pull_request: {} }), issue(4, { type: { name: 'Task' } }),
      ]]);
      if (path.includes('/sub_issues')) return JSON.stringify([[issue(6, { type: { name: 'Task' }, state: 'closed' }), issue(7, { type: { name: 'Task' } }), issue(8)]]);
      throw new Error(`Unerwartet: ${args.join(' ')}`);
    });
    return { backlog, sent };
  }

  test('verbindet Issues aller Seiten mit Status und Sprint aus dem Project', async () => {
    expect(await fake().backlog.list()).toMatchObject([
      { number: 1, type: 'Feature', status: 'Ready', sprint: 'Sprint 1', parent: null },
      { number: 2, type: 'User Story', status: null, sprint: null, parent: 1 },
    ]);
  });

  test('schreibt den Status als Option und nimmt fehlende Issues zuerst ins Project auf', async () => {
    const { backlog, sent } = fake();
    await backlog.setStatus(1, 'Ready');
    await backlog.setStatus(2, 'Backlog');
    expect(sent).toEqual([
      { path: 'PATCH users/o/projectsV2/3/items/77', body: { fields: [{ id: 11, value: 's2' }] } },
      { path: 'POST users/o/projectsV2/3/items', body: { type: 'Issue', owner: 'o', repo: 'r', number: 2 } },
      { path: 'PATCH users/o/projectsV2/3/items/78', body: { fields: [{ id: 11, value: 's1' }] } },
    ]);
    await expect(backlog.setStatus(1, 'Done')).rejects.toThrow('kennt den Status');
  });

  test('nutzt ein Label, wenn der Issue Type fehlt, und verknüpft das Feature', async () => {
    const { backlog, sent } = fake();
    await backlog.create({ type: 'User Story', title: 'x', body: '', parent: 1 });
    expect(sent.slice(0, 2)).toEqual([
      { path: 'POST repos/o/r/issues', body: { title: 'x', body: '', labels: ['user story'] } },
      { path: 'POST repos/o/r/issues/1/sub_issues', body: { sub_issue_id: 500 } },
    ]);
  });

  test('legt Tickets ohne Typ ohne Status ins Project', async () => {
    const { backlog, sent } = fake();
    expect(await backlog.create({ type: null, title: 'x', body: '', parent: null })).toMatchObject({ type: null, status: null });
    expect(sent).toEqual([
      { path: 'POST repos/o/r/issues', body: { title: 'x', body: '' } },
      { path: 'POST users/o/projectsV2/3/items', body: { type: 'Issue', owner: 'o', repo: 'r', number: 5 } },
    ]);
  });

  describe('wenn GitHub ein neues Ticket selbst ins Project aufnimmt', () => {
    /** Die Automatik greift zwischen dem Lesen des Projects und dem Aufnehmen. `delay`: So oft fehlt der Eintrag danach noch beim Lesen. */
    function racing(message: string, delay = 0) {
      const sent: string[] = [];
      let reads = 0;
      let added = false;
      const backlog = new GitHubBacklog(config, async (args, input) => {
        const path = args.find((arg) => /^(repos|users)\b/.test(arg))!;
        if (input) {
          sent.push(`${args[args.indexOf('--method') + 1]} ${path}`);
          if (!path.endsWith('/items')) return JSON.stringify(issue(5));
          added = true;
          throw new Error(message);
        }
        if (path.includes('/fields')) return JSON.stringify([fields]);
        if (path.includes('/items')) return JSON.stringify([added && reads++ >= delay ? [{ id: 80, content_type: 'Issue', content: { number: 5, repository_url: 'https://api.github.com/repos/o/r' }, fields: [] }] : []]);
        return JSON.stringify([{ name: 'Bug' }]);
      }, 0);
      return { backlog, sent };
    }
    const exists = 'GitHub: gh: Content already exists in this project (HTTP 422)';

    test.each([0, 2])('setzt den Status am vorhandenen Eintrag, auch wenn er erst nach %i Versuchen erscheint', async (delay) => {
      const { backlog, sent } = racing(exists, delay);
      expect(await backlog.create({ type: 'Bug', title: 'x', body: '', parent: null })).toMatchObject({ number: 5, status: 'Backlog' });
      expect(sent).toEqual(['POST repos/o/r/issues', 'POST users/o/projectsV2/3/items', 'PATCH users/o/projectsV2/3/items/80']);
    });

    test('legt ein Ticket für die Inbox ohne Fehler an', async () => {
      const { backlog, sent } = racing(exists);
      expect(await backlog.create({ type: null, title: 'x', body: '', parent: null })).toMatchObject({ number: 5, status: null });
      expect(sent).toEqual(['POST repos/o/r/issues', 'POST users/o/projectsV2/3/items']);
    });

    test('verschweigt andere Fehler nicht', async () => {
      await expect(racing('GitHub: gh: Forbidden (HTTP 403)').backlog.create({ type: 'Bug', title: 'x', body: '', parent: null })).rejects.toThrow('403');
    });
  });

  test('setzt den Typ nachträglich als Issue Type oder Label und kommentiert', async () => {
    const { backlog, sent } = fake();
    await backlog.setType(5, 'Bug');
    await backlog.setType(5, 'User Story');
    await backlog.comment(5, 'Nein');
    expect(sent).toEqual([
      { path: 'PATCH repos/o/r/issues/5', body: { type: 'Bug' } },
      { path: 'POST repos/o/r/issues/5/labels', body: { labels: ['user story'] } },
      { path: 'POST repos/o/r/issues/5/comments', body: { body: 'Nein' } },
    ]);
  });

  test('legt Tasks als Sub-Issue an und hält sie aus dem Backlog', async () => {
    const { backlog, sent } = fake();
    expect(await backlog.createTask(2, 'Suche bauen')).toBe(5);
    expect(sent).toEqual([
      { path: 'POST repos/o/r/issues', body: { title: 'Suche bauen', body: '', type: 'Task' } },
      { path: 'POST repos/o/r/issues/2/sub_issues', body: { sub_issue_id: 500 } },
    ]);
    expect(await backlog.openTasks(2)).toEqual([7]);
    expect((await backlog.list()).map(({ number }) => number)).toEqual([1, 2]);
  });

  test('zählt Freigaben nur für den aktuellen Stand und ignoriert Forks', async () => {
    const pull = (number: number, full_name: string) => ({ number, html_url: 'u', title: 't', state: 'open', merged_at: null, head: { ref: 'feature/1-x', sha: 'neu', repo: { full_name } } });
    const backlog = new GitHubBacklog(config, async (args) => {
      const path = args.at(-1)!;
      if (path.includes('/check-runs')) return JSON.stringify({ check_runs: [{ name: 'test', status: 'completed', conclusion: 'timed_out', html_url: null }] });
      if (path.includes('/reviews')) return JSON.stringify([[{ user: { login: 'a' }, state: 'APPROVED', commit_id: 'alt' }, { user: { login: 'b' }, state: 'APPROVED', commit_id: 'neu' }]]);
      return JSON.stringify([[pull(9, 'fremd/r'), pull(8, 'o/r')]]);
    });
    expect(await backlog.pullRequest('feature/1-')).toMatchObject({ number: 8, approvedBy: ['b'], checks: [{ state: 'fehlgeschlagen' }] });
  });

  test('reicht PRs über die App mit kurzlebigem, eingeschränktem Token ein', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'factory-key-'));
    const keyFile = join(folder, 'app.pem');
    await writeFile(keyFile, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const calls: { url: string; auth: string; body: unknown }[] = [];
    const submitter = new AppSubmitter(config, { id: '42', keyFile }, async (url, init) => {
      calls.push({ url: String(url).replace('https://api.github.com/', ''), auth: (init!.headers as Record<string, string>).authorization!, body: init!.body ? JSON.parse(String(init!.body)) : null });
      return Response.json(String(url).endsWith('/installation') ? { id: 5 } : String(url).endsWith('/access_tokens') ? { token: 'kurz' } : { number: 8, html_url: 'u' });
    });
    expect(await submitter.create({ branch: 'feature/1', title: 't', body: 'b' })).toEqual({ number: 8, url: 'u' });
    expect(calls.map((call) => call.url)).toEqual(['repos/o/r/installation', 'app/installations/5/access_tokens', 'repos/o/r/pulls']);
    expect(calls[1]!.body).toEqual({ repositories: ['r'], permissions: { pull_requests: 'write', contents: 'read' } });
    expect(calls[2]).toMatchObject({ auth: 'Bearer kurz', body: { head: 'feature/1', base: 'main' } });
    await rm(folder, { recursive: true });
  });
});

describe('Agentenruntime', () => {
  const task = { phase: 'tests', role: 'R', worktree: '/w', prompt: 'p', outputSchema: { type: 'object' }, signal: new AbortController().signal, confirmShell: async () => true } as const;
  const sdk = (result: Partial<AgentResult>, seen: SdkTask[] = []) => new SdkAgentRuntime({ id: 'claude', unavailable: async () => undefined, run: async (input) => { seen.push(input); return { status: 'completed', text: '', denials: [], ...result }; } }, 'm');

  test('übersetzt Auftrag und Ergebnis', async () => {
    const seen: SdkTask[] = [];
    expect(await sdk({ data: { ok: 1 } }, seen).run(task)).toEqual({ ok: 1 });
    expect(seen[0]).toMatchObject({ phase: 'implementation', model: 'm', schema: { type: 'object' } });
    expect(await seen[0]!.approveShell!('ls')).toBe(true);
  });

  test('meldet Fehler samt abgelehnter Aktionen', async () => {
    await expect(sdk({ status: 'failed', error: 'kaputt', denials: [{ action: 'write', target: '/etc', reason: 'außerhalb' }] }).run(task)).rejects.toThrow('R: kaputt Abgelehnt: write /etc: außerhalb');
  });

  test('läuft über die Anmeldung bei gh, ohne Schlüssel für die Claude API', async () => {
    const copilot = { ...config, agent: { runtime: 'copilot', model: 'm' } } as const;
    expect((await createSource(copilot, {}, async () => 'gho_x')).runtime('m')).toMatchObject({ name: 'Copilot SDK mit m' });
    expect((await createSource(copilot, {}, async () => 'gho_x')).runtime('fusion')).toMatchObject({ name: 'Copilot SDK mit Copilot Fusion' });
    expect((await createSource(copilot, { COPILOT_GITHUB_TOKEN: 'x' }, async () => { throw new Error('nicht gefragt'); })).runtime('m')).toMatchObject({ name: 'Copilot SDK mit m' });
  });

  test('nennt fehlende Zugangsdaten, statt die Runtime zu wechseln', async () => {
    const create = async (runtime: FactoryConfig['agent']['runtime'], env: NodeJS.ProcessEnv) => (await createSource({ ...config, agent: { runtime, model: 'm' } }, env, async () => undefined)).runtime('m');
    expect(await create('copilot', { ANTHROPIC_API_KEY: 'x' })).toContain('gh auth login');
    expect(await create('copilot-anthropic', { COPILOT_GITHUB_TOKEN: 'x' })).toContain('ANTHROPIC_API_KEY');
    expect(await create('claude', { COPILOT_GITHUB_TOKEN: 'x' })).toContain('ANTHROPIC_API_KEY');
  });
});

test('liest JUnit-Berichte mit Fehlern, Entities und Ausgaben', () => {
  expect(parseJUnit(`<testsuite><testcase name="a &quot;b&quot; &gt; c" time="1"/>
    <testcase classname="x" name="rot"><failure message="a > b">x</failure></testcase>
    <testcase name="kaputt"><error/></testcase><testcase name="aus"><skipped/></testcase>
    <testcase name="laut"><system-out><![CDATA[<failure></testcase>]]></system-out></testcase></testsuite>`)).toEqual([
    { name: 'a "b" > c', status: 'bestanden' }, { name: 'rot', status: 'fehlgeschlagen' }, { name: 'kaputt', status: 'nicht ausführbar' },
    { name: 'aus', status: 'übersprungen' }, { name: 'laut', status: 'bestanden' },
  ]);
});

test('findet und öffnet Seiten der Spezifikation', async () => {
  const specification = new Specification(root);
  expect((await specification.search('sub-branch gibt es nicht 123'))).toEqual([]);
  expect((await specification.search('zwölf review-agenten')).map((hit) => hit.id)).toContain('CC-002');
  expect(await specification.page('FR-003')).toMatchObject({ title: 'Feature delegieren', type: 'functional-requirement' });
  expect(await specification.page('../../../package')).toBeNull();
});
