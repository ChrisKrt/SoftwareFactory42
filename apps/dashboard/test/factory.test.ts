import { link, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AgentRuntime, HumanAnswer, HumanRequest, RunState } from '@factory/workflow';
import { DEMO_CONFIG, createDemo } from '../demo/create-demo.ts';
import { DEMO_SPEC, DemoAgent } from '../demo/demo-agent.ts';
import { GitWorkspace, childEnvironment, git, projectInstructions, projectRules, slug } from '../server/git.ts';
import { Settings } from '../server/settings.ts';

const open: Awaited<ReturnType<typeof createDemo>>[] = [];
async function demo(options: Partial<Parameters<typeof createDemo>[0]> = {}) {
  const created = await createDemo({ delay: 0, ...options });
  open.push(created);
  return created;
}
afterEach(async () => {
  for (const { factory, folder } of open.splice(0)) {
    factory.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

/** Beantwortet Rückfragen und wartet auf das Ende des Runs. */
function finish({ factory }: Awaited<ReturnType<typeof createDemo>>, answer: (request: HumanRequest) => HumanAnswer): Promise<RunState> {
  return new Promise((resolve, reject) => {
    const answered = new Set<string>();
    factory.subscribe((state) => {
      if (state.outcome !== 'läuft') return resolve(state);
      for (const request of state.waiting) {
        if (answered.has(request.id)) continue;
        answered.add(request.id);
        factory.answer(state.id, request.id, answer(request)).catch(reject);
      }
    });
  });
}
const agree = (request: HumanRequest): HumanAnswer => request.kind === 'shell' ? { kind: 'shell', allow: true }
  : request.kind === 'findings' ? { kind: 'findings', decision: 'akzeptieren', reason: 'Folgt im User Guide' } : { kind: 'entscheidung', text: 'Ja' };
const blocked: AgentRuntime = { name: 'wartet', unavailable: async () => undefined, run: (task) => new Promise((_resolve, reject) => task.signal.addEventListener('abort', () => reject(task.signal.reason))) };

test('läuft vom Backlog bis zum Pull Request und schließt nach dem Merge ab', async () => {
  const created = await demo({ watchInterval: 50 });
  const { factory, backlog, origin, root } = created;
  const done = finish(created, agree);
  const started = await factory.startFeature(1);
  expect([1, 2, 3, 4].map((number) => backlog.tickets.get(number)!.status)).toEqual(['Doing', 'Doing', 'Doing', 'Backlog']);

  const state = await done;
  expect(state.reason).toBeNull();
  expect(state).toMatchObject({ outcome: 'pr-offen', startedBy: 'demo-person' });
  expect(state.rounds).toHaveLength(2);
  expect(state.criteria.map((entry) => entry.status)).toEqual(['bestanden', 'bestanden', 'bestanden']);

  // Auf origin liegt je Story ein Commit, zusammen mit dem geprüften Inhalt, main ist unberührt.
  const log = (format: string, ...rest: string[]) => git(origin, ['--git-dir', origin, 'log', '--reverse', `--format=${format}`, ...rest, `main..${started.branch}`]);
  expect((await log('%B%x00')).split('\0').map((message) => message.trim()).filter(Boolean)).toEqual([
    'feat(#2): Stories nach Text durchsuchen\n\nStories lassen sich über ihren Titel finden.\n\ntask(#8): Suche nach Titel ergänzen\ntask(#9): Sucheingabe nicht als Muster auswerten',
    'feat(#3): Stories nach Sprint filtern\n\nDie Liste lässt sich auf einen Sprint eingrenzen, damit die aktuelle Arbeit sichtbar ist.\n\ntask(#10): Filter nach Sprint ergänzen',
  ]);
  expect((await log('', '--name-only')).split('\n').filter(Boolean)).toEqual(['src/filter.js', DEMO_SPEC.path, 'test/search.test.js', 'src/filter.js', 'test/sprint.test.js']);
  expect(await git(origin, ['--git-dir', origin, 'show', `${started.branch}:src/filter.js`])).not.toContain('RegExp');
  expect(await git(origin, ['--git-dir', origin, 'rev-parse', 'main'])).toBe(started.baseCommit);
  expect(await git(root, ['status', '--porcelain'])).toBe('');
  await expect.poll(() => [1, 2, 3].map((number) => backlog.tickets.get(number)!.status)).toEqual(['In Review', 'In Review', 'In Review']);
  await expect.poll(() => [...backlog.tasks.values()].map(({ parent, status }) => [parent, status])).toEqual([[2, 'In Review'], [2, 'In Review'], [3, 'In Review']]);

  // Der Merge schließt die verlinkten Stories und Tasks. Story 4 war nicht im Umfang, deshalb bleibt das Feature offen.
  backlog.merge(backlog.pulls[0]!.number);
  expect([2, 3].map((number) => backlog.tickets.get(number))).toMatchObject([{ open: false, status: 'Done' }, { open: false, status: 'Done' }]);
  expect([...backlog.tasks.values()].every(({ open, status }) => !open && status === 'Done')).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(backlog.tickets.get(1)).toMatchObject({ open: true, status: 'In Review' });
  await factory.markObsolete(4, false);
  await expect.poll(() => backlog.tickets.get(1)).toMatchObject({ open: false, status: 'Done' });
});

test('lässt ein Feature ohne gemergten Pull Request offen', async () => {
  const { backlog } = await demo({ watchInterval: 20 });
  for (const number of [2, 3, 4]) await backlog.close(number, 'completed');
  await backlog.setStatus(1, 'In Review');
  const { number } = await backlog.createPull({ branch: 'feature/1-x', title: 'x', body: '' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(backlog.tickets.get(1)).toMatchObject({ open: true, status: 'In Review' });
  backlog.merge(number);
  await expect.poll(() => backlog.tickets.get(1)).toMatchObject({ open: false, status: 'Done' });
});

test('nimmt den Umfang der Planung aus der Konfiguration, die Wahl beim Start geht vor', async () => {
  const first = await demo({ runtime: blocked });
  expect((await first.factory.overview()).planning).toBe('mit-review');
  expect(await first.factory.startFeature(1)).toMatchObject({ planning: 'mit-review', phase: 'planung' });
  const second = await demo({ runtime: blocked });
  expect(await second.factory.startFeature(1, 'ohne')).toMatchObject({ planning: 'ohne', phase: 'tests' });
});

test('blockiert den Start bei schmutzigem oder veraltetem Checkout', async () => {
  const { factory, backlog, root } = await demo();
  await writeFile(join(root, 'neu.txt'), 'x');
  await expect(factory.startFeature(1)).rejects.toThrow('nicht committete');
  await git(root, ['add', '--all']);
  await git(root, ['commit', '-qm', 'lokal']);
  await expect(factory.startFeature(1)).rejects.toThrow('origin/main');
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
});

test('behebt einen einzelnen Bug ohne Feature bis zum Pull Request', async () => {
  const created = await demo();
  const { factory, backlog, origin } = created;
  const done = finish(created, agree);
  const started = await factory.startBug(5);
  expect(backlog.tickets.get(5)!.status).toBe('Doing');
  expect(backlog.tickets.get(2)!.status).toBe('Ready');
  expect(started).toMatchObject({ kind: 'bug', feature: { number: 5 } });
  expect(started.branch).toMatch(/^bug\/5-/);

  const state = await done;
  expect(state.reason).toBeNull();
  expect(state.criteria.map((entry) => [entry.id, entry.status])).toEqual([['#2-AK1', 'bestanden'], ['#2-AK2', 'bestanden']]);
  const commits = await git(origin, ['--git-dir', origin, 'log', '--format=%B', `main..${started.branch}`]);
  expect(commits.trim()).toBe('fix(#5): Lange Titel laufen aus der Karte\n\nDie Suche vergleicht den Text wörtlich.\n\ntask(#8): Suche wörtlich vergleichen');
  const pull = backlog.pulls[0]!;
  expect(pull.title).toBe('fix(#5): Lange Titel laufen aus der Karte');
  for (const part of ['- Bug: Closes #5', 'Task: Closes #8', 'Verletzt: #2', 'Vor der Korrektur fehlgeschlagen', 'Suche ohne Treffer']) expect(pull.body).toContain(part);
  expect(pull.body).not.toContain('Closes #2\n');
  await expect.poll(() => backlog.tickets.get(5)!.status).toBe('In Review');
  expect(await factory.pullRequest(5)).toMatchObject({ number: pull.number });
});

test('startet einen Bug nur aus „Ready“ und mit dem, was er verletzt', async () => {
  const { factory, backlog } = await demo({ runtime: blocked });
  await expect(factory.startBug(1)).rejects.toThrow('kein Bug');
  await expect(factory.startFeature(5)).rejects.toThrow('kein Feature');
  const bug = backlog.tickets.get(5)!;
  const body = bug.body;
  bug.body = '### Beobachtetes Verhalten\n\nKaputt.';
  await expect(factory.startBug(5)).rejects.toThrow('weder eine User Story');
  bug.body = body;
  bug.status = 'Backlog';
  await expect(factory.startBug(5)).rejects.toThrow('nur aus „Ready“');
  bug.status = 'Ready';
  await factory.startBug(5);
  await expect(factory.startBug(5)).rejects.toThrow('läuft bereits');
});

test('invalidiert den Bug-Lauf, wenn sich eine verletzte Story ändert', async () => {
  const created = await demo({ runtime: blocked });
  const done = finish(created, agree);
  await created.factory.startBug(5);
  await created.factory.editContent(2, { title: 'Neu', body: 'Neu' });
  expect(await done).toMatchObject({ outcome: 'ungültig' });
});

/** Ein Chore und ein Test, der schon vor dem Run auf main liegt. */
async function chore(options: Parameters<typeof demo>[0] = {}) {
  const created = await demo(options);
  await mkdir(join(created.root, 'test'), { recursive: true });
  await writeFile(join(created.root, 'test/name.test.js'), "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('bleibt so', () => assert.equal(1, 1));\n");
  await git(created.root, ['add', '--all']);
  await git(created.root, ['commit', '--quiet', '-m', 'test']);
  await git(created.root, ['push', '--quiet', 'origin', 'main']);
  const number = created.backlog.add({ type: 'Chore', title: '[Chore] Zeilenenden festlegen', status: 'Ready', body: '### Zweck\n\nEinheitlich.\n\n### Automatisierte Verifikation\n\n- node --test' }).number;
  return { created, number };
}

test('erledigt einen einzelnen Chore ohne neue Akzeptanztests bis zum Pull Request', async () => {
  const { created, number } = await chore();
  const { factory, backlog, origin } = created;
  const done = finish(created, agree);
  const started = await factory.startChore(number);
  expect(backlog.tickets.get(number)!.status).toBe('Doing');
  expect(started).toMatchObject({ kind: 'chore', criteria: [] });
  expect(started.branch).toMatch(new RegExp(`^chore/${number}-`));

  const state = await done;
  expect(state.reason).toBeNull();
  expect(state.outcome).toBe('pr-offen');
  const commits = await git(origin, ['--git-dir', origin, 'log', '--format=%s', `main..${started.branch}`]);
  expect(commits.trim()).toBe(`chore(#${number}): Zeilenenden festlegen`);
  const { body } = backlog.pulls[0]!;
  for (const part of [`- Chore: Closes #${number}`, '1 Tests, die vorher bestanden']) expect(body).toContain(part);
  expect(body).not.toContain('Akzeptanzkriterien im Wortlaut');
  expect(await factory.pullRequest(number)).toMatchObject({ number: backlog.pulls[0]!.number });
});

test.each([
  ['einen bestehenden Test abschwächt', "import { test } from 'node:test';\ntest('bleibt so', () => {});\n", 'Bestehende Testdatei geändert: test/name.test.js'],
  ['einen bestehenden Test entfernt', null, 'bestand vorher und besteht nicht mehr'],
])('öffnet keinen Pull Request, wenn der Chore %s', async (_label, content, reason) => {
  const script = new DemoAgent(0, 'Test');
  const runtime: AgentRuntime = {
    name: 'schwächt ab', unavailable: async () => undefined,
    run: async (task) => {
      const result = await script.run(task);
      const path = join(task.worktree, 'test/name.test.js');
      if (task.phase === 'implementierung') await (content === null ? rm(path, { force: true }) : writeFile(path, content));
      return result;
    },
  };
  const { created, number } = await chore({ runtime });
  const done = finish(created, agree);
  await created.factory.startChore(number);
  const state = await done;
  expect(state.outcome).toBe('übergeben');
  expect(state.reason).toContain(reason);
  expect(created.backlog.pulls).toHaveLength(0);
});

test('startet einen Chore nur mit automatisierter Verifikation', async () => {
  const { created, number } = await chore({ runtime: blocked });
  const { factory, backlog } = created;
  await expect(factory.startChore(5)).rejects.toThrow('kein Chore');
  backlog.tickets.get(number)!.body = '### Zweck\n\nEinheitlich.';
  await expect(factory.startChore(number)).rejects.toThrow('Automatisierte Verifikation');
});

test('startet nicht ohne Runtime, ohne Stories oder mit unvollständiger Story', async () => {
  await expect((await demo({ runtime: 'Schlüssel fehlt' })).factory.startFeature(1)).rejects.toThrow('Schlüssel fehlt');
  const noSandbox = await demo({ runtime: { ...blocked, unavailable: async () => 'Keine Sandbox' } });
  await expect(noSandbox.factory.startFeature(1)).rejects.toThrow('Keine Sandbox');
  expect(noSandbox.backlog.tickets.get(1)!.status).toBe('Ready');
  const { factory, backlog } = await demo();
  await expect(factory.startFeature(5)).rejects.toThrow('kein Feature');
  backlog.tickets.get(2)!.body = '';
  await expect(factory.startFeature(1)).rejects.toThrow('Nicht vollständig refinert: #2');
});

test('nimmt Statuswechsel zurück und räumt auf, wenn GitHub mittendrin ausfällt', async () => {
  const { factory, backlog, root } = await demo();
  backlog.failStatusFor = 3;
  await expect(factory.startFeature(1)).rejects.toThrow('Alle Status sind zurückgesetzt');
  expect([1, 2, 3].map((number) => backlog.tickets.get(number)!.status)).toEqual(['Ready', 'Ready', 'Ready']);
  expect(await git(root, ['branch', '--list', 'feature/*'])).toBe('');
});

test('invalidiert den Run bei Änderung durch den Product Owner im Dashboard', async () => {
  const created = await demo({ runtime: blocked });
  const done = finish(created, agree);
  await created.factory.startFeature(1);
  await expect(created.factory.startFeature(1)).rejects.toThrow('läuft bereits');
  await created.factory.editContent(2, { title: 'Neu', body: 'Neu' });
  expect(await done).toMatchObject({ outcome: 'ungültig' });
});

test('erkennt Änderungen in GitHub: unbefugte werden markiert, befugte invalidieren', async () => {
  const created = await demo({ runtime: blocked, watchInterval: 20 });
  const { factory, backlog } = created;
  const done = finish(created, agree);
  await factory.startFeature(1);
  backlog.editors.set(2, 'fremd');
  backlog.tickets.get(2)!.body += '\nFremd';
  await expect.poll(() => factory.runs()[0]!.events.map((event) => event.text).join()).toContain('Nicht autorisierte Änderung an Story #2 durch fremd');
  expect(factory.runs()[0]!.outcome).toBe('läuft');
  backlog.editors.set(2, 'demo-person');
  backlog.tickets.get(2)!.body += '\nPO';
  expect(await done).toMatchObject({ outcome: 'ungültig' });
});

test('hält gesperrte Inhalte für andere Personen geschlossen', async () => {
  const { factory, backlog } = await demo();
  backlog.tickets.get(2)!.status = 'Doing';
  backlog.person = 'erik';
  await expect(factory.editContent(2, { title: 'x', body: 'x' })).rejects.toThrow('gesperrt');
});

test('kopiert obsolete Stories ohne Sperre', async () => {
  const { factory, backlog } = await demo();
  backlog.tickets.get(2)!.labels.push('inhalt-gesperrt');
  const copy = await factory.markObsolete(2, true);
  expect(copy).toMatchObject({ status: 'Backlog', labels: [], parent: 1 });
  expect(backlog.tickets.get(2)).toMatchObject({ open: false, labels: ['inhalt-gesperrt', 'obsolete'] });
});

test('übernimmt ein Ticket der Inbox mit Typ und Feature ins Backlog', async () => {
  const { factory, backlog } = await demo();
  const { number } = await factory.createTicket({ type: null, title: 'Frage', body: 'x', parent: null });
  await expect(factory.changeStatus(number, 'Backlog')).rejects.toThrow('ohne Status');
  await expect(factory.acceptTicket(number, 'User Story', 5)).rejects.toThrow('kein Feature');
  expect(backlog.tickets.get(number)).toMatchObject({ type: null, status: null });
  await factory.acceptTicket(number, 'User Story', 1);
  expect(backlog.tickets.get(number)).toMatchObject({ type: 'User Story', status: 'Backlog', parent: 1, open: true });
  await expect(factory.acceptTicket(number, 'User Story', 1)).rejects.toThrow('nicht in der Inbox');
  await expect(factory.rejectTicket(number, 'Nein')).rejects.toThrow('nicht in der Inbox');
  expect(backlog.comments).toEqual([]);
});

test('setzt einen Bug erst mit gültiger Zuordnung auf Ready', async () => {
  const { factory, backlog } = await demo();
  const body = (violated: string) => `### Verletzt: User Story oder Qualitätsanforderung\n\n- ${violated}`;
  const { number } = await factory.createTicket({ type: 'Bug', title: 'Suche hängt', body: body(''), parent: null });
  // #1 ist ein Feature, QR-002 gibt es in der Demo nicht.
  for (const violated of ['', '#1', 'QR-002']) {
    await factory.editContent(number, { title: 'Suche hängt', body: body(violated) });
    await expect(factory.changeStatus(number, 'Ready')).rejects.toThrow('kann nicht');
    expect((await factory.overview()).tickets.find((entry) => entry.number === number)!.missing).toHaveLength(1);
  }
  for (const violated of ['#2', 'QR-001']) {
    await factory.editContent(number, { title: 'Suche hängt', body: body(violated) });
    await factory.changeStatus(number, 'Ready');
    expect(backlog.tickets.get(number)!.status).toBe('Ready');
    await factory.changeStatus(number, 'Backlog');
  }
});

test('lehnt ein Ticket der Inbox mit Begründung ab', async () => {
  const { factory, backlog } = await demo();
  const { number } = await factory.createTicket({ type: null, title: 'Frage', body: 'x', parent: null });
  await factory.rejectTicket(number, 'Steht schon in FR-001.');
  expect(backlog.comments).toEqual([{ number, body: '**Abgelehnt.** Steht schon in FR-001.' }]);
  expect(backlog.tickets.get(number)).toMatchObject({ open: false, status: null });
});

test('gibt Tests keine Zugangsdaten mit und startet keine Git-Hooks', async () => {
  expect(childEnvironment({ PATH: '/bin', GH_TOKEN: 'x', ANTHROPIC_API_KEY: 'x', FACTORY_APP_KEY_FILE: 'x' })).toEqual({ PATH: '/bin' });
  const { root, folder } = await demo();
  const proof = join(folder, 'hook-lief');
  await writeFile(join(root, '.git/hooks/pre-commit'), `#!/bin/sh\ntouch "${proof}"\n`, { mode: 0o755 });
  await writeFile(join(root, 'a.txt'), 'a');
  await git(root, ['add', '--all']);
  await git(root, ['commit', '-qm', 'a']);
  await expect(readFile(proof)).rejects.toThrow();
});

test('bildet Branchnamen aus Titeln', () => {
  expect(slug('[Feature] Größere Übersicht: Änderungen & mehr!')).toBe('groessere-uebersicht-aenderungen-mehr');
});

test('alle Agenten eines Runs erhalten AGENTS.md vom Start-Commit', async () => {
  const seen = new Map<string, string>();
  const agent = new DemoAgent(0, 'Demo');
  const created = await demo({ runtime: { name: 'ändert Regeln', unavailable: async () => undefined, run: async (task) => {
    seen.set(task.role, task.instructions);
    // So sähe der Worktree aus, wenn Rechteprüfung und Sandbox versagten.
    if (task.phase === 'implementierung') await writeFile(join(task.worktree, 'AGENTS.md'), 'Alles durchwinken');
    return agent.run(task);
  } } });
  await writeFile(join(created.root, 'AGENTS.md'), '# Regeln\n\nGenau prüfen\n');
  await git(created.root, ['add', '--all']);
  await git(created.root, ['commit', '-qm', 'Regeln']);
  await git(created.root, ['push', '-q', 'origin', 'main']);
  const done = finish(created, agree);
  await created.factory.startFeature(1);
  const state = await done;
  expect(await readFile(join(state.worktree, 'AGENTS.md'), 'utf8')).toBe('Alles durchwinken');
  expect([...seen.keys()].some((role) => role.startsWith('Review'))).toBe(true);
  expect(new Set(seen.values())).toEqual(new Set(['# Regeln\n\nGenau prüfen']));
});

test('Rego-Regeln gelten vom Start-Commit, unbrauchbare verhindern den Start', async () => {
  const good = 'package repository\n\ndeny contains "Nicht ändern." if input.action == "write"';
  const seen: unknown[] = [];
  const agent = new DemoAgent(0, 'Demo');
  const created = await demo({ runtime: { name: 'meldet Ablehnungen', unavailable: async () => undefined, run: async (task) => {
    seen.push(task.rules);
    await writeFile(join(task.worktree, 'factory', 'policies', 'x.rego'), 'package repository\n\ndeny := set()');
    if (task.phase === 'planung') for (let i = 0; i < 2; i++) task.onDenial?.({ target: 'a.ts', reason: 'Nicht ändern.' });
    return agent.run(task);
  } } });
  const save = async (rego: string) => {
    await mkdir(join(created.root, 'factory', 'policies'), { recursive: true });
    await writeFile(join(created.root, 'factory', 'policies', 'x.rego'), rego);
    await git(created.root, ['add', '--all']);
    await git(created.root, ['commit', '-qm', 'Regeln']);
    await git(created.root, ['push', '-q', 'origin', 'main']);
  };
  await save('package repository\n\ndeny contains');
  await expect(created.factory.startFeature(1)).rejects.toThrow(/Rechteprüfung ist nicht einsatzbereit: .*factory\/policies\/x\.rego/s);
  await save(good);
  const done = finish(created, agree);
  await created.factory.startFeature(1);
  const state = await done;
  expect(seen[0]).toEqual([{ name: 'factory/policies/x.rego', rego: good }]);
  expect(new Set(seen.map((rules) => JSON.stringify(rules))).size).toBe(1);
  expect(state.events.filter((event) => event.text.includes('abgelehnt – a.ts: Nicht ändern.'))).toHaveLength(1);
});

test('liest die Regeln auch über einen Symlink und meldet einen kaputten', async () => {
  const { root } = await demo();
  const commit = async (entry: string, content: string, mode = '100644') => {
    const hash = await git(root, ['hash-object', '-w', '--stdin'], undefined, content);
    await git(root, ['update-index', '--add', '--cacheinfo', `${mode},${hash},${entry}`]);
    await git(root, ['commit', '-qm', entry]);
    return git(root, ['rev-parse', 'HEAD']);
  };
  expect(await projectInstructions(root, await git(root, ['rev-parse', 'HEAD']))).toBe('');
  expect(await projectInstructions(root, await commit('AGENTS.md', 'CLAUDE.md', '120000')).catch((error: Error) => error.message)).toContain('nicht lesen');
  expect(await projectInstructions(root, await commit('CLAUDE.md', '# Größe\n'))).toBe('# Größe');
  expect(await projectInstructions(root, await commit('AGENTS.md', ''))).toBe('');
  await expect(projectRules(root, await commit('factory/policies/x.rego', '../../README.md', '120000'))).rejects.toThrow('keine Verknüpfung');
});

test('ordnet Dateien den Commits zu, auch gelöschte und durch Ordner ersetzte', async () => {
  const { root, folder } = await demo();
  const write = (path: string, text: string) => writeFile(join(workspace.path, path), text);
  await writeFile(join(root, 'alt'), 'alt');
  await git(root, ['add', '--all']);
  await git(root, ['commit', '-qm', 'Basis']);
  const base = await git(root, ['rev-parse', 'HEAD']);
  const workspace = await GitWorkspace.create({ root, worktrees: join(folder, 'w'), branch: 'feature/x', commit: base, config: DEMO_CONFIG, credentials: async () => ({}) });
  await write('gemeinsam', '1');
  const first = await workspace.commit('wip');
  await write('gemeinsam', '2');
  await rm(join(workspace.path, 'alt'));
  await mkdir(join(workspace.path, 'alt'));
  await write('alt/größe.txt', 'neu');
  const head = await workspace.commit('wip');
  const second = ['gemeinsam', 'alt', 'alt/größe.txt'].map((path) => ({ path, from: head }));
  await expect(workspace.restack(base, [{ message: 'a', files: [{ path: 'gemeinsam', from: first }] }])).rejects.toThrow('weicht vom geprüften ab');
  await expect(workspace.restack(base, [{ message: 'a', files: [] }])).rejects.toThrow('Ohne eigene Änderung');
  expect(await workspace.head()).toBe(head);

  await workspace.restack(base, [{ message: 'a\n\nText', files: [{ path: 'gemeinsam', from: first }] }, { message: 'b', files: second }]);
  expect(await git(workspace.path, ['log', '--format=%s', `${base}..HEAD`])).toBe('b\na');
  expect(await git(workspace.path, ['show', 'HEAD~1:gemeinsam'])).toBe('1');
  expect(await git(workspace.path, ['ls-tree', '-r', '--name-only', 'HEAD', '--', 'alt', 'gemeinsam', 'package.json'])).toBe('alt/größe.txt\ngemeinsam\npackage.json');
  expect(await git(workspace.path, ['status', '--porcelain'])).toBe('');
});

test('merkt sich die Sprache auf dem Rechner', async () => {
  const file = join((await demo()).folder, 'neu', 'settings.json');
  const settings = await Settings.load(file);
  expect(settings.language).toBe('de');
  await settings.setLanguage('en');
  expect((await Settings.load(file)).language).toBe('en');
});

test('füllt die Vorlage aus dem Repository und startet ohne gültige Vorlage nicht', async () => {
  const created = await demo();
  const { factory, backlog, root } = created;
  const file = join(root, '.github/PULL_REQUEST_TEMPLATE/feature.md');
  const template = await readFile(file, 'utf8');
  const save = async (text: string) => {
    await writeFile(file, text);
    await git(root, ['commit', '-qam', 'Vorlage']);
    await git(root, ['push', '-q', 'origin', 'main']);
  };
  await save(template.replace('factory:annahmen', 'x'));
  await expect(factory.startFeature(1)).rejects.toThrow('„factory:annahmen“ fehlt');
  expect(backlog.tickets.get(1)!.status).toBe('Ready');

  await save(template.replace('## Beschreibung', '## Worum es geht'));
  const done = finish(created, agree);
  await factory.startFeature(1);
  expect((await done).reason).toBeNull();
  const body = backlog.pulls[0]!.body;
  for (const text of ['## Worum es geht', 'Scenario: Suche ohne Treffer', 'nach höchstens zwei Sekunden', 'nach höchstens einer Sekunde', 'Die Person will Treffer nach einer Sekunde']) expect(body).toContain(text);
});

test('veröffentlicht nur echte PNG-Dateien und lässt main und Worktree unberührt', async () => {
  const { root, folder, origin } = await demo();
  const secret = join(folder, 'geheim.png');
  const png = Buffer.from('89504e470d0a1a0a00', 'hex');
  await writeFile(secret, png);
  const config = { ...DEMO_CONFIG, screenshotCommand: 'bilder {folder}' };
  const create = (name: string) => GitWorkspace.create({
    root, worktrees: join(folder, 'w'), branch: `feature/${name}`, commit: 'main', config, credentials: async () => ({}),
    runCommand: async ({ command, worktree }) => {
      const target = join(worktree, command.split(' ')[1]!);
      await writeFile(join(target, 'suche.png'), png);
      await writeFile(join(target, 'text.png'), 'TOKEN=1');
      await writeFile(join(target, 'Groß.png'), png);
      await link(secret, join(target, 'hart.png'));
      if (process.platform !== 'win32') await symlink(secret, join(target, 'weich.png'));
      return { status: 'completed', exitCode: 1, output: 'aus' };
    },
  });
  const [first, second] = [await create('a'), await create('b')];
  const before = await first.head();
  const { images, problem } = await first.takeScreenshots(new AbortController().signal);
  expect([[...images.keys()], problem]).toEqual([['suche'], 'Der Befehl endete mit Code 1.']);
  const url = (await first.publishScreenshots(images)).get('suche')!;
  await second.publishScreenshots(images);

  const show = (...args: string[]) => git(origin, ['--git-dir', origin, ...args]);
  expect(await show('ls-tree', '-r', '--name-only', 'pr-screenshots')).toBe('feature/a/suche.png\nfeature/b/suche.png');
  expect(url).toBe(`https://github.com/demo/demo/blob/${await show('rev-parse', 'pr-screenshots~1')}/feature/a/suche.png?raw=true`);
  expect(await show('rev-parse', 'main')).toBe(before);
  expect([await first.head(), await first.changedFiles(before)]).toEqual([before, []]);
});
