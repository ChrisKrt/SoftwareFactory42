import { randomUUID } from 'node:crypto';
import { HttpAgent } from '@ag-ui/client';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { createDemo } from '../demo/create-demo.ts';
import { createServer } from '../server/http.ts';

const { factory, conversations, pulls, pullStore, specification, folder, backlog } = await createDemo({ delay: 0 });
const app = await createServer(factory, specification, join(folder, 'kein-build'), conversations, pulls);
afterAll(async () => {
  factory.close();
  await conversations.close();
  await app.close();
  await rm(folder, { recursive: true, force: true });
});
const headers = { host: 'localhost:4242', 'x-factory': '1' };

test('weist fremde Hosts, fremde Origins und Schreibzugriffe ohne Header ab', async () => {
  const status = async (method: 'GET' | 'POST', custom: Record<string, string>) => (await app.inject({ method, url: method === 'GET' ? '/api/overview' : '/api/features/1/start', headers: custom })).statusCode;
  expect(await status('GET', { host: 'evil.example' })).toBe(403);
  expect(await status('GET', { host: 'localhost:4242', origin: 'https://evil.example' })).toBe(403);
  expect(await status('POST', { host: 'localhost:4242' })).toBe(403);
  expect(await status('POST', { ...headers, origin: 'http://localhost:9999' })).toBe(403);
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
  expect(await status('GET', { host: 'localhost:4242' })).toBe(200);
});

test('liefert Berechtigungen statt Rollen', async () => {
  const overview = (await app.inject({ url: '/api/overview', headers })).json();
  expect(overview).not.toHaveProperty('roles');
  expect(overview.tickets[1].permissions).toEqual({ editContent: true, markObsolete: true, statuses: ['Backlog'] });
});

test('stellt die Sprache um, der Commits und Tickets folgen', async () => {
  const put = (language: string) => app.inject({ method: 'PUT', url: '/api/language', headers, payload: { language } });
  expect((await put('fr')).statusCode).toBe(400);
  expect((await put('en')).json()).toEqual({ language: 'en' });
  expect((await app.inject({ url: '/api/overview', headers })).json().language).toBe('en');
  await put('de');
});

test('meldet Regelverstöße und ungültige Eingaben verständlich', async () => {
  const patch = (payload: object) => app.inject({ method: 'PATCH', url: '/api/tickets/2', headers, payload });
  const rule = await patch({ kind: 'status', status: 'Done' });
  expect([rule.statusCode, rule.json().error]).toEqual([409, '#2 kann nicht von „Ready“ auf „Done“ wechseln.']);
  expect((await patch({ kind: 'content', title: ' ', body: '' })).statusCode).toBe(400);
  expect((await patch({ kind: 'sprint', sprint: 'Sprint 2' })).statusCode).toBe(200);
  expect(backlog.tickets.get(2)!.sprint).toBe('Sprint 2');
});

test('verlangt in der Inbox einen Typ zum Übernehmen und eine Begründung zum Ablehnen', async () => {
  const post = (action: string, payload: object) => app.inject({ method: 'POST', url: `/api/tickets/7/${action}`, headers, payload });
  expect((await post('accept', { type: null, parent: null })).json().error).toBe('Wähle einen Typ.');
  expect((await post('reject', { reason: ' ' })).json().error).toBe('Die Begründung fehlt.');
  expect(backlog.tickets.get(7)).toMatchObject({ open: true, status: null });
  expect((await post('accept', { type: 'Chore', parent: null })).statusCode).toBe(200);
  expect(backlog.tickets.get(7)).toMatchObject({ type: 'Chore', status: 'Backlog' });
});

test('nimmt beim Start nur einen bekannten Umfang der Planung an', async () => {
  const start = (payload: object) => app.inject({ method: 'POST', url: '/api/features/1/start', headers, payload });
  const wrong = await start({ planning: 'egal' });
  expect([wrong.statusCode, wrong.json().error]).toEqual([400, 'Diesen Umfang der Planung gibt es nicht.']);
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
});
const run = (content: string, rest: object = {}) => ({ threadId: randomUUID(), runId: randomUUID(), state: null, tools: [], context: [], forwardedProps: {}, messages: [{ id: '1', role: 'user', content }], ...rest });

test('führt Gespräche über die API und prüft Eingaben', async () => {
  const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, headers, ...(payload ? { payload } : {}) });
  const context = (value: unknown) => ({ context: [{ description: 'x', value: JSON.stringify(value) }] });
  expect((await post('/api/agui', run('x', context({ kind: 'seite', id: '../x', lines: null })))).statusCode).toBe(400);
  expect((await post('/api/agui', run('x', { context: [{ description: 'x', value: '{' }] }))).statusCode).toBe(400);
  expect((await post('/api/agui', run('x', { threadId: '../x' }))).statusCode).toBe(400);
  expect((await post('/api/agui', run(' '))).statusCode).toBe(400);
  expect((await post('/api/agui', run('x', { forwardedProps: { view: { kind: 'seite', id: '../x' } } }))).statusCode).toBe(400);
  expect((await post('/api/agui', run('x', { forwardedProps: { agent: 'admin' } }))).statusCode).toBe(400);
  expect((await post('/api/agui', run('x', { forwardedProps: { view: { kind: 'ticket', number: 99 } } }))).json().error).toBe('Ticket #99 gibt es nicht.');
  const input = run('Frage', context({ kind: 'seite', id: 'FR-001', lines: null }));
  const answered = await post('/api/agui', input);
  expect(answered.headers['content-type']).toContain('text/event-stream');
  expect(answered.body).toContain('"RUN_FINISHED"');
  expect((await app.inject({ url: `/api/agui/${input.threadId}`, headers })).statusCode).toBe(204);
  expect((await post('/api/agui', { ...input, runId: randomUUID() })).statusCode).toBe(200);
  expect(conversations.list()[0]!.messages).toHaveLength(4);
  expect((await post(`/api/conversations/${input.threadId}/end`)).statusCode).toBe(400);
  expect((await post(`/api/conversations/${input.threadId}/loeschen`)).statusCode).toBe(400);
});

test('spricht AG-UI so, dass der offizielle Client die Antwort samt Formular versteht', async () => {
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const agent = new HttpAgent({ url: `${address}/api/agui`, headers: { 'x-factory': '1' }, threadId: randomUUID(), initialMessages: [{ id: '1', role: 'user', content: 'Was durchsucht die Suche?' }] });
  const { newMessages } = await agent.runAgent({});
  expect(newMessages.find((entry) => entry.role === 'assistant' && entry.content)?.content).toContain('FR-001');
  expect(newMessages.filter((entry) => entry.role === 'tool').length).toBeGreaterThan(0);
  expect(newMessages.find((entry) => entry.role === 'activity')).toMatchObject({ activityType: 'a2ui-surface', content: { a2ui_operations: [{ version: '1.0' }] } });
  expect(agent.state).toMatchObject({ id: agent.threadId, status: 'bereit' });
});

test('prüft Review und Merge über die API', async () => {
  const { agent, own } = await pullStore.seed();
  const post = (url: string, payload: object, custom: Record<string, string> = headers) => app.inject({ method: 'POST', url: `/api/pull-requests/${url}`, headers: custom, payload });
  const { head } = (await app.inject({ url: `/api/pull-requests/${own}`, headers })).json();
  expect((await post(`${own}/merge`, { head, exception: true }, { host: 'localhost:4242' })).statusCode).toBe(403);
  expect((await post(`${own}/merge`, { head: 'main', exception: true })).statusCode).toBe(400);
  expect((await post(`${own}/merge`, { head })).statusCode).toBe(400);
  expect((await post(`${own}/merge`, { head, exception: false })).statusCode).toBe(409);
  expect((await post(`${agent}/merge`, { head, exception: true })).statusCode).toBe(409);
  expect((await post(`${agent}/reviews`, { event: 'bypass', body: '', head, comments: [] })).statusCode).toBe(400);
  expect(pullStore.merged).toEqual([]);
  expect((await post(`${own}/merge`, { head, exception: true })).statusCode).toBe(200);
  expect((await app.inject({ url: '/api/pull-requests', headers })).json().find((pull: { number: number }) => pull.number === own).state).toBe('gemergt');
});

test('übernimmt Vorschläge nur über eine Anfrage des Dashboards und nur einmal', async () => {
  const threadId = randomUUID();
  await app.inject({ method: 'POST', url: '/api/agui', headers, payload: { ...run('Mach daraus ein Ticket', { forwardedProps: { view: { kind: 'inbox' } } }), threadId } });
  const [proposal] = conversations.list().find((entry) => entry.id === threadId)!.messages[1]!.proposals;
  const settle = (payload: object, custom: Record<string, string> = headers) => app.inject({ method: 'POST', url: `/api/conversations/${threadId}/proposals`, headers: custom, payload });
  const before = backlog.tickets.size;
  const input = { ids: [proposal!.id], action: 'übernehmen' };
  expect((await settle(input, { host: 'localhost:4242' })).statusCode).toBe(403);
  expect((await settle({ ...input, action: 'mergen' })).statusCode).toBe(400);
  expect((await settle({ ...input, edited: { title: 'a\nb', body: 'x' } })).statusCode).toBe(400);
  expect((await settle({ ...input, ids: [randomUUID()] })).statusCode).toBe(409);
  expect(backlog.tickets.size).toBe(before);
  expect((await settle({ ...input, edited: { title: 'Meine Fassung', body: 'Mein Text' } })).json()).toEqual({ settled: 1, failed: 0 });
  expect((await settle(input)).statusCode).toBe(409);
  expect([...backlog.tickets.values()].filter((ticket) => ticket.title === 'Meine Fassung')).toMatchObject([{ type: null, status: null, body: expect.stringContaining('Mein Text') }]);
});
