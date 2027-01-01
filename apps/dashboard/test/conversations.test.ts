import { access, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AgentRuntime, AgentTask, ConversationState } from '@factory/workflow';
import { createDemo } from '../demo/create-demo.ts';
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
const proposal = { number: 4, type: 'User Story', title: 'Neu', body: 'Neu', reason: 'r' };

test('refinert eine Story über Rückfrage bis „Ready“ und legt eine weitere an', async () => {
  const created = await demo();
  const { conversations, factory, backlog } = created;
  const { id } = await conversations.startRefinement(4, 'Refine');
  expect((await settled(created, id)).messages[1]!.questions).toHaveLength(1);
  await conversations.say(id, 'Eigener Name');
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
  const { id } = await created.conversations.startRefinement(4, 'Los');
  const { messages } = await settled(created, id);
  expect(messages[1]!.changes).toEqual([]);
  expect(messages[1]!.rejected.map((entry) => entry.target)).toEqual(['#4', '#2', '#5']);
  for (const number of [2, 4, 5]) expect(created.backlog.tickets.get(number)!.body).toBe(before.get(number)!.body);
  await expect(created.conversations.startRefinement(4, 'Los')).rejects.toThrow('nur vor „Doing“');
});

test('überschreibt keine Änderung, die die Person während der Antwort gemacht hat', async () => {
  const created = await demo(script(async () => {
    await created.factory.editContent(4, { title: 'Von mir', body: 'Von mir' });
    return { reply: 'x', questions: [], changes: [proposal] };
  }));
  const { id } = await created.conversations.startRefinement(4, 'Los');
  expect((await settled(created, id)).messages[1]!.rejected[0]!.reason).toContain('inzwischen');
  expect(created.backlog.tickets.get(4)!.title).toBe('Von mir');
});

test('Refinement und Feature-Run schließen sich gegenseitig aus', async () => {
  const waiting = script((task) => new Promise((_resolve, reject) => task.signal.addEventListener('abort', () => reject(task.signal.reason))));
  const { conversations, factory, backlog } = await demo(waiting);
  const { id } = await conversations.startRefinement(4, 'Los');
  await expect(factory.startFeature(1)).rejects.toThrow('läuft ein Refinement');
  await expect(conversations.startRefinement(1, 'Los')).rejects.toThrow('läuft schon ein Refinement');
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
  await conversations.end(id);
  await factory.startFeature(1);
  await expect(conversations.startRefinement(4, 'Los')).rejects.toThrow('läuft ein Run');
});

test('die KI liest einen sauberen Stand ohne lokale Dateien und verschwindet danach wieder', async () => {
  let folder = '';
  let phase = '';
  const created = await demo(script(async (task) => {
    folder = task.worktree;
    phase = task.phase;
    expect(await readdir(folder)).not.toContain('geheim.key');
    expect(await task.confirmShell('ls')).toBe(false);
    return { reply: 'x', sources: [] };
  }));
  await writeFile(join(created.root, 'geheim.key'), 'x');
  const { id } = await created.conversations.startDiscussion(null, 'Frage');
  expect((await settled(created, id)).error).toBeNull();
  expect(phase).toBe('diskussion');
  await created.conversations.end(id);
  await expect(access(folder)).rejects.toThrow();
});

test('zeigt erfundene Quellen und unvollständige Antworten', async () => {
  const answers: unknown[] = [{ reply: 'x', sources: ['FR-001', '[[FR-999-erfunden]]'] }, { reply: '' }];
  const created = await demo(script(async () => answers.shift()));
  const { id } = await created.conversations.startDiscussion('FR-001', 'Frage');
  expect((await settled(created, id)).messages[1]).toMatchObject({ sources: ['FR-001'], rejected: [{ target: 'Quelle FR-999' }] });
  await created.conversations.say(id, 'Weiter');
  expect((await settled(created, id)).error).toContain('unvollständig');
});

test('reicht das Ergebnis einer Diskussion erst nach Freigabe als PR in die Inbox ein', async () => {
  const created = await demo();
  const { conversations, backlog, origin, root } = created;
  const { id } = await conversations.startDiscussion('FR-001', 'Was durchsucht die Suche?');
  await settled(created, id);
  conversations.draftNote(id);
  const { note } = await settled(created, id);
  expect(backlog.pulls).toEqual([]);

  await writeFile(join(root, 'lokal.txt'), 'x');
  await expect(conversations.submitNote(id, note!)).rejects.toThrow('nicht committete');
  await rm(join(root, 'lokal.txt'));

  await conversations.submitNote(id, { ...note!, title: 'Suche: nur offene Tickets' });
  const [pull] = backlog.pulls;
  const ticket = [...backlog.tickets.values()].at(-1)!;
  expect(ticket).toMatchObject({ type: 'Chore', title: 'Notiz aufnehmen: Suche: nur offene Tickets' });
  expect(pull).toMatchObject({ title: `chore(#${ticket.number}): ${ticket.title}` });
  const files = await git(origin, ['--git-dir', origin, 'diff', '--name-only', `main..${pull!.branch}`]);
  expect(files).toMatch(/^sys42\/spec\/inbox\/\d{4}-\d\d-\d\d-suche-nur-offene-tickets\.md$/);
  expect(await git(origin, ['--git-dir', origin, 'log', '--format=%s', `main..${pull!.branch}`])).toBe(pull!.title);
  expect(await git(root, ['branch', '--list', 'spec/*'])).toBe('');
  await expect(conversations.submitNote(id, note!)).rejects.toThrow('schon eingereicht');
});

test('startet ohne Runtime kein Gespräch', async () => {
  const { conversations } = await demo('Anmeldung fehlt');
  await expect(conversations.startDiscussion(null, 'x')).rejects.toThrow('Anmeldung fehlt');
  expect(conversations.list()).toEqual([]);
});
