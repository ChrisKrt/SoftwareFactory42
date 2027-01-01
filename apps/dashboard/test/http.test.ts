import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { createDemo } from '../demo/create-demo.ts';
import { createServer } from '../server/http.ts';
import { Specification } from '../server/spec.ts';

const { factory, folder, backlog } = await createDemo({ delay: 0 });
const app = await createServer(factory, new Specification(join(import.meta.dirname, '../../..')), join(folder, 'kein-build'));
afterAll(async () => {
  factory.close();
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

test('meldet Regelverstöße und ungültige Eingaben verständlich', async () => {
  const patch = (payload: object) => app.inject({ method: 'PATCH', url: '/api/tickets/2', headers, payload });
  const rule = await patch({ kind: 'status', status: 'Done' });
  expect([rule.statusCode, rule.json().error]).toEqual([409, '#2 kann nicht von „Ready“ auf „Done“ wechseln.']);
  expect((await patch({ kind: 'content', title: ' ', body: '' })).statusCode).toBe(400);
  expect((await patch({ kind: 'sprint', sprint: 'Sprint 2' })).statusCode).toBe(200);
  expect(backlog.tickets.get(2)!.sprint).toBe('Sprint 2');
});
