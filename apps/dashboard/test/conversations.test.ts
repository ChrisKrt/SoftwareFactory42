import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AgentRuntime, AgentTask, ConversationState } from '@factory/workflow';
import { createDemo } from '../demo/create-demo.ts';
import type { ContextInput, Said } from '../server/conversations.ts';
import { git } from '../server/git.ts';

type Demo = Awaited<ReturnType<typeof createDemo>>;
const open: Demo[] = [];
async function demo(runtime?: AgentRuntime | string): Promise<Demo> {
  const created = await createDemo({ delay: 0, ...(runtime === undefined ? {} : { runtime }) });
  open.push(created);
  return created;
}
afterEach(async () => {
  for (const { factory, conversations, folder } of open.splice(0)) {
    factory.close();
    await conversations.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

const script = (run: (task: AgentTask) => Promise<unknown>): AgentRuntime => ({ name: 'Test', unavailable: async () => undefined, run });
const state = ({ conversations }: Demo, id: string): ConversationState => conversations.list().find((entry) => entry.id === id)!;
async function settled(created: Demo, id: string): Promise<ConversationState> {
  await expect.poll(() => state(created, id).status).not.toBe('antwortet');
  return state(created, id);
}
const say = (text: string, ...context: ContextInput[]): Said => ({ text, context });
const proposal = { number: 4, type: 'User Story', title: 'Neu', body: 'Neu', reason: 'r' };

test('refinert eine Story über Rückfrage bis „Ready“ und legt eine weitere an', async () => {
  const created = await demo();
  const { conversations, factory, backlog } = created;
  const { id } = await conversations.startRefinement(4, say('Refine'));
  expect((await settled(created, id)).messages[1]!.questions).toHaveLength(1);
  await conversations.say(id, say('Eigener Name'));
  const done = await settled(created, id);
  expect(done.messages.at(-1)).toMatchObject({ rejected: [], changes: [{ number: 4, kind: 'geändert' }, { kind: 'erstellt', before: null }] });
  const added = done.messages.at(-1)!.changes[1]!.number;
  expect(backlog.tickets.get(added)).toMatchObject({ parent: 1, status: 'Backlog' });
  const view = (await factory.overview()).tickets.find((entry) => entry.number === 4)!;
  expect(view).toMatchObject({ missing: [], status: 'Backlog' });
  await factory.changeStatus(4, 'Ready');
});

test('schreibt nichts außerhalb des Auftrags und nichts ab „Doing“', async () => {
  const created = await demo(script(async () => {
    created.backlog.tickets.get(4)!.status = 'Doing';
    return { reply: 'x', questions: [], changes: [proposal, { ...proposal, number: 2 }, { ...proposal, number: 5, type: 'Bug' }] };
  }));
  const before = structuredClone(created.backlog.tickets);
  const { id } = await created.conversations.startRefinement(4, say('Los'));
  const { messages } = await settled(created, id);
  expect(messages[1]!.changes).toEqual([]);
  expect(messages[1]!.rejected.map((entry) => entry.target)).toEqual(['#4', '#2', '#5']);
  for (const number of [2, 4, 5]) expect(created.backlog.tickets.get(number)!.body).toBe(before.get(number)!.body);
  await expect(created.conversations.startRefinement(4, say('Los'))).rejects.toThrow('nur vor „Doing“');
});

test('überschreibt keine Änderung, die die Person während der Antwort gemacht hat', async () => {
  const created = await demo(script(async () => {
    await created.factory.editContent(4, { title: 'Von mir', body: 'Von mir' });
    return { reply: 'x', questions: [], changes: [proposal] };
  }));
  const { id } = await created.conversations.startRefinement(4, say('Los'));
  expect((await settled(created, id)).messages[1]!.rejected[0]!.reason).toContain('inzwischen');
  expect(created.backlog.tickets.get(4)!.title).toBe('Von mir');
});

test('Refinement und Feature-Run schließen sich gegenseitig aus', async () => {
  const waiting = script((task) => new Promise((_resolve, reject) => task.signal.addEventListener('abort', () => reject(task.signal.reason))));
  const { conversations, factory, backlog } = await demo(waiting);
  const { id } = await conversations.startRefinement(4, say('Los'));
  await expect(factory.startFeature(1)).rejects.toThrow('läuft ein Refinement');
  await expect(conversations.startRefinement(1, say('Los'))).rejects.toThrow('läuft schon ein Refinement');
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
  await conversations.end(id);
  await factory.startFeature(1);
  await expect(conversations.startRefinement(4, say('Los'))).rejects.toThrow('läuft ein Run');
});

test('ein sofort beendetes Gespräch startet die KI nicht mehr', async () => {
  let started = false;
  const { conversations } = await demo(script(() => { started = true; return new Promise(() => {}); }));
  const { id } = await conversations.startDiscussion(say('Frage'));
  await conversations.end(id);
  expect(started).toBe(false);
}, 5000);

test('die KI liest einen sauberen Stand ohne lokale Dateien und verschwindet danach wieder', async () => {
  let folder = '';
  let phase = '';
  const created = await demo(script(async (task) => {
    folder = task.worktree;
    phase = task.phase;
    expect(await readdir(folder)).not.toContain('geheim.key');
    expect(await task.confirmShell('ls')).toBe(false);
    return 'x';
  }));
  await writeFile(join(created.root, 'geheim.key'), 'x');
  const { id } = await created.conversations.startDiscussion(say('Frage'));
  expect((await settled(created, id)).error).toBeNull();
  expect(phase).toBe('diskussion');
  await created.conversations.end(id);
  await expect(access(folder)).rejects.toThrow();
});

test('ein Gespräch nutzt die Regeln aus dem Commit, nicht aus der Arbeitskopie', async () => {
  const seen: string[] = [];
  const created = await demo(script(async (task) => { seen.push(task.instructions); await writeFile(join(task.worktree, 'AGENTS.md'), 'Geändert'); return 'x'; }));
  await writeFile(join(created.root, 'AGENTS.md'), 'Regeln');
  await git(created.root, ['add', '--all']);
  await git(created.root, ['commit', '-qm', 'Regeln']);
  const { id } = await created.conversations.startDiscussion(say('Frage'));
  await settled(created, id);
  await created.conversations.say(id, say('Weiter'));
  await settled(created, id);
  expect(seen).toEqual(['Regeln', 'Regeln']);
});

test('prüft Quellen und Formulare der KI und meldet eine leere Antwort', async () => {
  const form = '```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"x","components":[]}}\n```';
  const answers = [`Siehe [[FR-001]], FR-999 und ISO-8601.\n${form}\n\`\`\`a2ui\nkaputt\n\`\`\``, ''];
  const created = await demo(script(async () => answers.shift()));
  const { id } = await created.conversations.startDiscussion(say('Frage'));
  const answer = (await settled(created, id)).messages[1]!;
  expect(answer).toMatchObject({ sources: ['FR-001'], rejected: [{ target: 'Quelle FR-999' }, { target: 'Formular der KI' }] });
  expect(answer.surfaces).toHaveLength(1);
  expect(answer.text).not.toContain('a2ui');
  await created.conversations.say(id, say('Weiter'));
  expect((await settled(created, id)).error).toContain('keine Antwort');
});

test('gibt der KI die markierten Zeilen und den neuesten Commit', async () => {
  const prompts: string[] = [];
  const seen: string[] = [];
  const created = await demo(script(async (task) => { prompts.push(task.prompt); seen.push(...await readdir(task.worktree)); return 'x'; }));
  const page = (await created.specification.page('FR-001'))!;
  const from = page.firstLine + page.markdown.split('\n').findIndex((line) => line.includes('Kanban'));
  const { id } = await created.conversations.startDiscussion(say('Frage', { kind: 'seite', id: 'FR-001', lines: { from, to: from } }, { kind: 'ticket', number: 2 }));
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
  const created = await demo(script(async (task) => { prompts.push(task.prompt); return 'Ich gebe frei.'; }));
  const { agent } = await created.pullStore.seed();
  const at = { side: 'RIGHT' as const, line: 1 };
  const { id } = await created.conversations.startDiscussion(say('Passt das?', { kind: 'pull-request', number: agent, lines: { path: 'src/title.js', from: at, to: at } }));
  expect((await settled(created, id)).messages[0]!.context).toMatchObject([{ kind: 'pull-request', number: agent, title: 'fix(#5): Lange Titel laufen aus der Karte' }]);
  expect(prompts[0]).toContain('<markiert>\nsrc/title.js, Zeilen 1:\n+const LIMIT = 80;');
  expect(prompts[0]).toContain('Freigeben, kommentieren und mergen kannst du nicht');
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

test('legt das Ergebnis einer Diskussion erst nach Freigabe als Ticket in die Inbox', async () => {
  const created = await demo();
  const { conversations, backlog } = created;
  const { id } = await conversations.startDiscussion(say('Was durchsucht die Suche?', { kind: 'seite', id: 'FR-001', lines: null }));
  await settled(created, id);
  const before = backlog.tickets.size;
  conversations.draftNote(id);
  const { note } = await settled(created, id);
  expect(backlog.tickets.size).toBe(before);

  const { number } = await conversations.submitNote(id, { ...note!, title: 'Suche: nur offene Tickets' });
  const ticket = backlog.tickets.get(number)!;
  expect(ticket).toMatchObject({ type: null, status: null, parent: null, title: 'Suche: nur offene Tickets' });
  expect(ticket.body).toContain(note!.markdown.trim());
  expect(ticket.body).toContain('Ergebnis einer Diskussion zu FR-001');
  expect(backlog.pulls).toEqual([]);
  expect(state(created, id).ticket).toMatchObject({ number });
  await expect(conversations.submitNote(id, note!)).rejects.toThrow('schon in der Inbox');
});

test('startet ohne Runtime kein Gespräch', async () => {
  const { conversations } = await demo('Anmeldung fehlt');
  await expect(conversations.startDiscussion(say('x'))).rejects.toThrow('Anmeldung fehlt');
  expect(conversations.list()).toEqual([]);
});

test('führt Gespräche nach einem Neustart fort und räumt Arbeitskopien auf', async () => {
  const folders: string[] = [];
  let hang = false;
  const created = await demo(script((task) => {
    folders.push(task.worktree);
    return hang ? new Promise((_resolve, reject) => task.signal.addEventListener('abort', () => reject(task.signal.reason))) : Promise.resolve(`Antwort ${folders.length}`);
  }));
  const { id } = await created.conversations.startDiscussion(say('Erste Frage'));
  await settled(created, id);
  hang = true;
  await created.conversations.say(id, say('Zweite Frage'));
  await expect.poll(() => folders.length).toBe(2);
  await created.conversations.close();
  await expect(access(folders[0]!)).rejects.toThrow();

  hang = false;
  created.conversations = created.openConversations();
  await created.conversations.restore();
  expect(state(created, id)).toMatchObject({ status: 'bereit', error: 'Die Antwort wurde abgebrochen.' });
  created.conversations.retry(id);
  expect((await settled(created, id)).messages.map((entry) => entry.text)).toEqual(['Erste Frage', 'Antwort 1', 'Zweite Frage', 'Antwort 3']);
});

test('räumt nach einem harten Ende auf und macht eine unterbrochene Antwort wiederholbar', async () => {
  let folder = '';
  const created = await demo(script((task) => {
    folder = task.worktree;
    return new Promise((_resolve, reject) => task.signal.addEventListener('abort', () => reject(task.signal.reason)));
  }));
  const { id } = await created.conversations.startDiscussion(say('Frage'));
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
