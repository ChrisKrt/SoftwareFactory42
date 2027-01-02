import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { View } from '@factory/workflow';
import { git } from '../server/git.ts';
import { ALL, INBOX, answer, demo, hanging, say, script, settled, state } from './talk.ts';

test('den Agenten bestimmt der Server aus der Ansicht, eine andere Wahl muss dazu passen', async () => {
  const roles: string[] = [];
  const created = await demo(script(async (task) => { roles.push(task.role); return answer(); }));
  const { agent: pull } = await created.pullStore.seed();
  const views: [View, string][] = [[INBOX, 'Inbox-Agent'], [{ kind: 'ticket', number: 7 }, 'Inbox-Agent'], [{ kind: 'ticket', number: 4 }, 'Refinement-Agent'], [{ kind: 'seite', id: 'FR-001' }, 'Spezifikations-Agent'], [{ kind: 'pull-request', number: pull }, 'Review-Agent'], [ALL, 'Allgemeiner Agent']];
  for (const [view] of views) {
    const { id } = await created.conversations.start(view, say('Frage'));
    expect((await settled(created, id)).error).toBeNull();
  }
  expect(roles).toEqual(views.map(([, role]) => role));
  const { id } = await created.conversations.start({ kind: 'ticket', number: 4 }, { ...say('Frage'), agent: 'allgemein' });
  expect((await settled(created, id)).messages.map((entry) => entry.agent)).toEqual(['allgemein', 'allgemein']);
  await expect(created.conversations.start({ kind: 'pull-request', number: pull }, { ...say('x'), agent: 'refinement' })).rejects.toThrow('passt nicht zu dieser Ansicht');
  await expect(created.conversations.start({ kind: 'ticket', number: 99 }, say('x'))).rejects.toThrow('#99 gibt es nicht');
});

test('der Inbox-Agent kennt alle Tickets der Inbox, bei sehr vielen sagt der Chat, was fehlt', async () => {
  const prompts: string[] = [];
  const created = await demo(script(async (task) => { prompts.push(task.prompt); return answer(); }));
  const { id } = await created.conversations.start(INBOX, say('Frage'));
  expect((await settled(created, id)).messages[1]!.notices).toEqual([]);
  expect(prompts[0]).toContain('Kam im Review auf.');
  for (let index = 0; index < 40; index++) created.backlog.add({ type: null, status: null, title: `Flut ${index}`, body: 'x'.repeat(50_000) });
  await created.conversations.say(id, say('Frage'));
  const { notices } = (await settled(created, id)).messages.at(-1)!;
  expect(notices).toEqual(['Die Inbox hat 41 Tickets. Vollständig gelesen hat der Agent 30, von den übrigen kennt er nur den Titel.']);
  expect(prompts[1]!.length).toBeLessThan(200_000);
  expect(prompts[1]).toContain('Flut 39');
});

test('nur eine laufende Antwort sperrt den Start des Features, ein ruhendes Gespräch nicht', async () => {
  let hang = true;
  const { conversations, factory, backlog, ...rest } = await demo(script((task) => (hang ? hanging(task) : task.phase === 'refinement' ? Promise.resolve(answer()) : hanging(task))));
  const { id } = await conversations.start({ kind: 'ticket', number: 4 }, say('Los'));
  await expect(factory.startFeature(1)).rejects.toThrow('Zu #1 antwortet gerade ein Agent');
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
  conversations.stop(id);
  const created = { conversations, factory, backlog, ...rest };
  await settled(created, id);
  await factory.startFeature(1);
  // Auch während des Runs beantwortet der Agent Fragen.
  hang = false;
  await conversations.say(id, say('Was passiert gerade?'));
  expect((await settled(created, id)).error).toBeNull();
});

test('Gespräche verschiedener Ansichten laufen nebeneinander und kennen sich nicht', async () => {
  const prompts: string[] = [];
  const created = await demo(script(async (task) => { prompts.push(task.prompt); return answer('GEHEIM-A'); }));
  const first = await created.conversations.start({ kind: 'ticket', number: 4 }, say('Frage zu A'));
  const second = await created.conversations.start({ kind: 'ticket', number: 5 }, say('Frage zu B'));
  await Promise.all([settled(created, first.id), settled(created, second.id)]);
  await created.conversations.say(second.id, say('Noch eine'));
  await settled(created, second.id);
  expect(prompts.at(-1)).toContain('Frage zu B');
  expect(prompts.at(-1)).not.toContain('Frage zu A');
});

test('eine sofort abgebrochene Antwort startet die KI nicht mehr', async () => {
  let started = false;
  const created = await demo(script((task) => { started = true; return hanging(task); }));
  const { conversations } = created;
  const { id } = await conversations.start(ALL, say('Frage'));
  conversations.stop(id);
  await settled(created, id);
  expect(started).toBe(false);
});

test('die KI liest einen sauberen Stand ohne lokale Dateien und verschwindet danach wieder', async () => {
  let folder = '';
  let phase = '';
  const created = await demo(script(async (task) => {
    folder = task.worktree;
    phase = task.phase;
    expect(await readdir(folder)).not.toContain('geheim.key');
    expect(await task.confirmShell('ls')).toBe(false);
    return answer();
  }));
  await writeFile(join(created.root, 'geheim.key'), 'x');
  const { id } = await created.conversations.start(ALL, say('Frage'));
  expect((await settled(created, id)).error).toBeNull();
  expect(phase).toBe('diskussion');
  await expect.poll(() => access(folder).then(() => 'da', () => 'weg')).toBe('weg');
});

test('ein Gespräch nutzt die Regeln aus dem Commit, nicht aus der Arbeitskopie', async () => {
  const seen: string[] = [];
  const created = await demo(script(async (task) => { seen.push(task.instructions); await writeFile(join(task.worktree, 'AGENTS.md'), 'Geändert'); return answer(); }));
  await writeFile(join(created.root, 'AGENTS.md'), 'Regeln');
  await git(created.root, ['add', '--all']);
  await git(created.root, ['commit', '-qm', 'Regeln']);
  const { id } = await created.conversations.start(ALL, say('Frage'));
  await settled(created, id);
  await created.conversations.say(id, say('Weiter'));
  await settled(created, id);
  expect(seen).toEqual(['Regeln', 'Regeln']);
});

test('prüft Quellen und Formulare der KI und meldet eine leere Antwort', async () => {
  const form = '```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"x","components":[]}}\n```';
  const answers = [answer(`Siehe [[FR-001]], FR-999 und ISO-8601.\n${form}\n\`\`\`a2ui\nkaputt\n\`\`\``), ''];
  const created = await demo(script(async () => answers.shift()));
  const { id } = await created.conversations.start(ALL, say('Frage'));
  const given = (await settled(created, id)).messages[1]!;
  expect(given).toMatchObject({ sources: ['FR-001'], rejected: [{ target: 'Formular der KI' }, { target: 'Quelle FR-999' }] });
  expect(given.surfaces).toHaveLength(1);
  expect(given.text).not.toContain('a2ui');
  await created.conversations.say(id, say('Weiter'));
  expect((await settled(created, id)).error).toContain('unvollständig');
});

test('gibt der KI die markierten Zeilen und den neuesten Commit', async () => {
  const prompts: string[] = [];
  const seen: string[] = [];
  const created = await demo(script(async (task) => { prompts.push(task.prompt); seen.push(...await readdir(task.worktree)); return answer(); }));
  const page = (await created.specification.page('FR-001'))!;
  const from = page.firstLine + page.markdown.split('\n').findIndex((line) => line.includes('Kanban'));
  const { id } = await created.conversations.start(ALL, say('Frage', { kind: 'seite', id: 'FR-001', lines: { from, to: from } }, { kind: 'ticket', number: 2 }));
  expect((await settled(created, id)).messages[0]!.context).toMatchObject([{ id: 'FR-001', title: page.title }, { number: 2 }]);
  expect(prompts[0]!.split('Kanban').length).toBeGreaterThan(2);
  expect(prompts[0]).toContain(created.backlog.tickets.get(2)!.title);

  await writeFile(join(created.root, 'neu.md'), 'x');
  await git(created.root, ['add', 'neu.md']);
  await git(created.root, ['commit', '--quiet', '-m', 'neu']);
  await created.conversations.say(id, say('Weiter'));
  await settled(created, id);
  expect(seen).toContain('neu.md');
  await expect(created.conversations.say(id, say('x', { kind: 'seite', id: 'FR-999', lines: null }))).rejects.toThrow('FR-999 gibt es nicht');
});

test('bespricht einen Pull Request mit Diff und markierten Zeilen, ohne ihn anzufassen', async () => {
  const prompts: string[] = [];
  const created = await demo(script(async (task) => { prompts.push(task.prompt); return answer('Ich gebe frei.'); }));
  const { agent } = await created.pullStore.seed();
  const at = { side: 'RIGHT' as const, line: 1 };
  const { id } = await created.conversations.start(ALL, say('Passt das?', { kind: 'pull-request', number: agent, lines: { path: 'src/title.js', from: at, to: at } }));
  expect((await settled(created, id)).messages[0]!.context).toMatchObject([{ kind: 'pull-request', number: agent, title: 'fix(#5): Lange Titel laufen aus der Karte' }]);
  expect(prompts[0]).toContain('<markiert>\nsrc/title.js, Zeilen 1:\n+const LIMIT = 80;');
  expect(await created.pulls.get(agent)).toMatchObject({ state: 'offen', reviews: [] });

  // Kommt ein Commit dazu, bespricht der Chat weiter den Stand, den die Seite zeigt.
  const { head } = await created.pulls.get(agent);
  await created.pullStore.commit('fix/5-lange-titel', 'nachgeschoben', { 'src/title.js': 'export const neu = 1;\n' });
  const newest = (await created.pulls.get(agent)).head;
  await created.conversations.say(id, say('Und jetzt?', { kind: 'pull-request', number: agent, head, lines: { path: 'src/title.js', from: at, to: at } }));
  await settled(created, id);
  expect(prompts[1]).toContain(`Stand ${head.slice(0, 8)}`);
  expect(prompts[1]).toContain(`neueren Stand ${newest.slice(0, 8)}`);
  expect(prompts[1]).toContain('<markiert>\nsrc/title.js, Zeilen 1:\n+const LIMIT = 80;');
  expect(prompts[1]).not.toContain('nachgeschoben');
  await expect(created.conversations.say(id, say('x', { kind: 'pull-request', number: 999, lines: null }))).rejects.toThrow('#999 gibt es nicht');
});

test('startet ohne Runtime kein Gespräch', async () => {
  const { conversations } = await demo('Anmeldung fehlt');
  await expect(conversations.start(ALL, say('x'))).rejects.toThrow('Anmeldung fehlt');
  expect(conversations.list()).toEqual([]);
});

test('führt Gespräche nach einem Neustart fort und räumt Arbeitskopien auf', async () => {
  const folders: string[] = [];
  let hang = false;
  const created = await demo(script((task) => {
    folders.push(task.worktree);
    return hang ? hanging(task) : Promise.resolve(answer(`Antwort ${folders.length}`));
  }));
  const { id } = await created.conversations.start(ALL, say('Erste Frage'));
  await settled(created, id);
  hang = true;
  await created.conversations.say(id, say('Zweite Frage'));
  await expect.poll(() => folders.length).toBe(2);
  await created.conversations.close();
  for (const folder of folders) await expect(access(folder)).rejects.toThrow();

  hang = false;
  created.conversations = created.openConversations();
  await created.conversations.restore();
  expect(state(created, id)).toMatchObject({ status: 'bereit', error: 'Die Antwort wurde abgebrochen.' });
  await created.conversations.retry(id);
  expect((await settled(created, id)).messages.map((entry) => entry.text)).toEqual(['Erste Frage', 'Antwort 1', 'Zweite Frage', 'Antwort 3']);
});

test('räumt nach einem harten Ende auf und macht eine unterbrochene Antwort wiederholbar', async () => {
  let folder = '';
  const created = await demo(script((task) => {
    folder = task.worktree;
    return hanging(task);
  }));
  const { id } = await created.conversations.start(ALL, say('Frage'));
  await expect.poll(() => folder).not.toBe('');
  const foreign = join(folder, '../gespraech-00000000');
  await mkdir(foreign);

  // Der alte Prozess ist ohne close() weg.
  const next = created.openConversations();
  await next.restore();
  await next.removeLeftovers();
  await expect(access(folder)).rejects.toThrow();
  await access(foreign);
  expect(next.list()).toMatchObject([{ id, status: 'bereit', error: expect.stringContaining('beendet') }]);
  await next.close();
});

test('übernimmt Gespräche aus der ersten Fassung: Änderungen sind erledigt, eine offene Notiz wird ein Entwurf', async () => {
  const created = await demo(script(async () => answer()));
  const folder = join(created.folder, 'conversations', 'checkout');
  await mkdir(folder, { recursive: true });
  const old = { questions: [], sources: [], rejected: [], surfaces: [], steps: [], context: [], changes: [] };
  const write = (id: string, family: number | null, rest: object) => writeFile(join(folder, `${id}.json`), JSON.stringify({ version: 1, family, state: { id, startedBy: 'p', startedAt: '2026-01-01', commit: 'c', error: null, note: null, ticket: null, ...rest } }));
  const [refinement, discussion] = ['10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002'];
  await write(refinement, 1, { status: 'beendet', topic: { kind: 'refinement', ticket: 4, title: 'Suche speichern' }, messages: [
    { ...old, at: '1', from: 'person', author: 'p', text: 'Refine' },
    { ...old, at: '2', from: 'ki', author: 'KI', text: 'Fertig', changes: [{ number: 4, url: 'u', type: 'User Story', kind: 'geändert', before: { title: 'a', body: 'a' }, after: { title: 'b', body: 'b' }, reason: 'r' }] },
  ] });
  await write(discussion, null, { status: 'bereit', topic: { kind: 'diskussion', title: 'Frage' }, note: { title: 'N', markdown: 'M' }, messages: [
    { ...old, at: '1', from: 'person', author: 'p', text: 'Frage', context: [{ kind: 'seite', id: 'FR-001', title: 'x', lines: null }] },
    { ...old, at: '2', from: 'ki', author: 'KI', text: 'Antwort' },
  ] });
  await created.conversations.restore();
  expect(state(created, refinement)).toMatchObject({ view: { kind: 'ticket', number: 4 }, status: 'bereit', title: 'Suche speichern', messages: [{ agent: null, proposals: [] }, { proposals: [{ kind: 'ändern', state: 'übernommen', result: { number: 4 } }] }] });
  const talk = state(created, discussion);
  expect(talk).toMatchObject({ view: { kind: 'seite', id: 'FR-001' }, messages: [{}, { proposals: [{ kind: 'entwurf', state: 'offen', after: { title: 'N', body: 'M' } }] }] });

  await created.conversations.settle(discussion, [talk.messages[1]!.proposals[0]!.id], 'übernehmen');
  await created.conversations.close();
  expect(JSON.parse(await readFile(join(folder, `${discussion}.json`), 'utf8'))).toMatchObject({ version: 2, state: { messages: [{}, { proposals: [{ state: 'übernommen' }] }] } });
});
