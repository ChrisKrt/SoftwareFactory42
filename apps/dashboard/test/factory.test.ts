import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AgentRuntime, HumanAnswer, HumanRequest, RunState } from '@factory/workflow';
import { createDemo } from '../demo/create-demo.ts';
import { childEnvironment, git, slug } from '../server/git.ts';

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
  const created = await demo();
  const { factory, backlog, origin, root } = created;
  const done = finish(created, agree);
  const started = await factory.startFeature(1);
  expect([1, 2, 3, 4].map((number) => backlog.tickets.get(number)!.status)).toEqual(['Doing', 'Doing', 'Doing', 'Backlog']);

  const state = await done;
  expect(state.reason).toBeNull();
  expect(state).toMatchObject({ outcome: 'pr-offen', startedBy: 'demo-person' });
  expect(state.rounds).toHaveLength(2);
  expect(state.criteria.map((entry) => entry.status)).toEqual(['bestanden', 'bestanden', 'bestanden']);

  // Auf origin liegt genau ein Commit mit dem geprüften Inhalt, main ist unberührt.
  expect(await git(origin, ['--git-dir', origin, 'log', '--format=%s', `main..${started.branch}`])).toBe('feat(#1): Stories suchen und filtern');
  expect(await git(origin, ['--git-dir', origin, 'show', `${started.branch}:src/filter.js`])).not.toContain('RegExp');
  expect(await git(origin, ['--git-dir', origin, 'rev-parse', 'main'])).toBe(started.baseCommit);
  expect(await git(root, ['status', '--porcelain'])).toBe('');
  await expect.poll(() => [1, 2, 3].map((number) => backlog.tickets.get(number)!.status)).toEqual(['In Review', 'In Review', 'In Review']);

  await expect(factory.completeFeature(1)).rejects.toThrow('noch nicht gemergt');
  backlog.pulls[0]!.state = 'gemergt';
  expect(await factory.completeFeature(1)).toEqual({ closed: [2, 3], remaining: [4] });
  await factory.markObsolete(4, false);
  expect(await factory.completeFeature(1)).toEqual({ closed: [1], remaining: [] });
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
