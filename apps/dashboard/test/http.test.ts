import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { createDemo } from '../demo/create-demo.ts';
import { createServer } from '../server/http.ts';

const { factory, conversations, specification, folder, backlog } = await createDemo({ delay: 0 });
const app = await createServer(factory, specification, join(folder, 'kein-build'), conversations);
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

test('nimmt beim Start nur einen bekannten Umfang der Planung an', async () => {
  const start = (payload: object) => app.inject({ method: 'POST', url: '/api/features/1/start', headers, payload });
  const wrong = await start({ planning: 'egal' });
  expect([wrong.statusCode, wrong.json().error]).toEqual([400, 'Diesen Umfang der Planung gibt es nicht.']);
  expect(backlog.tickets.get(1)!.status).toBe('Ready');
});

test('führt Gespräche über die API und prüft Eingaben', async () => {
  const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, headers, ...(payload ? { payload } : {}) });
  expect((await post('/api/conversations', { kind: 'diskussion', page: '../x', text: 'x' })).statusCode).toBe(400);
  expect((await post('/api/conversations', { kind: 'refinement', ticket: 4, text: ' ' })).statusCode).toBe(400);
  expect((await post('/api/conversations', { kind: 'refinement', ticket: 6, text: 'x' })).json().error).toBe('#6 ist geschlossen.');
  const started = await post('/api/conversations', { kind: 'diskussion', page: null, text: 'Frage' });
  const { id } = started.json();
  await expect.poll(() => conversations.list()[0]!.status).toBe('bereit');
  expect((await post(`/api/conversations/${id}/messages`, { text: 'Weiter' })).statusCode).toBe(200);
  expect((await post(`/api/conversations/${id}/end`)).statusCode).toBe(200);
  expect((await post(`/api/conversations/${id}/messages`, { text: 'Weiter' })).statusCode).toBe(409);
  expect((await post(`/api/conversations/${id}/loeschen`)).statusCode).toBe(400);
});
