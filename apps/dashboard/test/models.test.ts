import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer as createHttp } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import type { AgentRuntime, AgentTask } from '@factory/workflow';
import { createDemo } from '../demo/create-demo.ts';
import { createServer } from '../server/http.ts';
import { addModelRoutes } from '../server/model-routes.ts';
import { Providers, providerInput } from '../server/providers.ts';
import { Settings } from '../server/settings.ts';

const KEY = 'sk-sehr-geheim-4711';
const folder = await mkdtemp(join(tmpdir(), 'factory-models-'));
const { factory, conversations, specification, models, pulls, folder: demoFolder } = await createDemo({ delay: 0 });
const app = await createServer(factory, specification, join(folder, 'kein-build'), conversations, pulls);
addModelRoutes(app, models);
/** Anbieter, der seine Modelle nennt, aber nur mit dem richtigen Schlüssel. */
const provider = createHttp((request, response) => {
  if (request.url === '/weiter/models') return response.writeHead(302, { location: '/v1/models' }).end();
  if (request.headers.authorization !== `Bearer ${KEY}`) return response.writeHead(401).end();
  return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'gross' }, { id: 'klein' }] }));
});
await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
afterAll(async () => {
  factory.close();
  provider.close();
  await conversations.close();
  await app.close();
  for (const path of [folder, demoFolder]) await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const headers = { host: 'localhost:4242', 'x-factory': '1' };
const call = async (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const response = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  expect(response.body).not.toContain(KEY);
  return { status: response.statusCode, body: response.json() };
};
const input = (change: object = {}) => ({ id: null, name: 'Meiner', kind: 'kompatibel', baseUrl: `${origin}/v1/`, responses: false, models: ['gross'], apiKey: KEY, ...change });

test('wählt Copilot Fusion vor und trennt Chat und Läufe', async () => {
  const { body } = await call('GET', '/api/models');
  expect(body.selection).toEqual({ chat: 'fusion', lauf: 'fusion' });
  expect((await call('PUT', '/api/models/selection', { use: 'chat', model: 'gpt-6.1-terra' })).status).toBe(200);
  const overview = await factory.overview();
  expect([overview.chat.name, overview.runtime.name]).toEqual([expect.stringContaining('GPT-6.1 Terra'), expect.stringContaining('Copilot Fusion')]);
  expect(await call('PUT', '/api/models/selection', { use: 'chat', model: 'fusion:high' })).toMatchObject({ status: 409, body: { error: 'Copilot Fusion High: nicht im Copilot-Tarif enthalten' } });
  expect((await call('PUT', '/api/models/selection', { use: 'chat', model: 'gibtesnicht' })).status).toBe(409);
});

test('verwaltet eigene Anbieter, ohne den Schlüssel preiszugeben', async () => {
  expect((await call('POST', '/api/providers/models', input())).body).toEqual(['gross', 'klein']);
  expect((await call('POST', '/api/providers/models', input({ apiKey: 'falsch' }))).body.error).toBe('Der Anbieter lehnt den Schlüssel ab.');
  expect((await call('POST', '/api/providers/models', input({ baseUrl: `${origin}/weiter` }))).body.error).toContain('antwortet unter dieser Adresse nicht');
  expect((await call('POST', '/api/providers', input())).status).toBe(200);
  const { providers: [saved], models: list } = (await call('GET', '/api/models')).body;
  expect(saved).toMatchObject({ name: 'Meiner', baseUrl: `${origin}/v1`, key: 'gespeichert' });
  const model = list.find((entry: { group: string }) => entry.group === 'Meiner').id;
  await call('PUT', '/api/models/selection', { use: 'chat', model });
  expect((await factory.overview()).chat.name).toBe('Copilot SDK mit gross (Meiner)');

  // Der Schlüssel bleibt, solange die Adresse dieselbe ist.
  expect((await call('POST', '/api/providers', input({ id: saved.id, apiKey: '', models: ['gross', 'klein'] }))).status).toBe(200);
  for (const url of ['/api/providers', '/api/providers/models']) expect((await call('POST', url, input({ id: saved.id, apiKey: '', baseUrl: 'https://fremd.example/v1' }))).body.error).toContain('Gib den Schlüssel bitte noch einmal ein');

  expect((await call('DELETE', `/api/providers/${saved.id}`)).body.error).toContain('noch für den Chat gewählt');
  await call('PUT', '/api/models/selection', { use: 'chat', model: 'fusion' });
  expect((await call('DELETE', `/api/providers/${saved.id}`)).status).toBe(200);
  expect((await call('GET', '/api/models')).body.providers).toEqual([]);
});

test('lehnt unsichere Adressen und fehlende Schlüssel ab', async () => {
  for (const baseUrl of ['http://fremd.example/v1', 'https://a:b@fremd.example', 'https://fremd.example/?key=1', 'file:///etc/passwd', 'x']) expect((await call('POST', '/api/providers', input({ baseUrl }))).status).toBe(400);
  expect((await call('POST', '/api/providers', input({ kind: 'openai', apiKey: '' }))).body.error).toContain('fehlt der Schlüssel');
  expect((await app.inject({ method: 'POST', url: '/api/providers', headers: { host: headers.host }, payload: input() })).statusCode).toBe(403);
});

// Läuft in der CI auch unter Windows und prüft dort die Verschlüsselung mit DPAPI.
test('behält Anbieter und Wahl über einen Neustart', async () => {
  const file = join(folder, 'neu', 'providers.json');
  const id = await (await Providers.load(file)).save(providerInput.parse(input()));
  expect(await readFile(file, 'utf8')).not.toContain(KEY);
  if (process.platform === 'win32') expect(await readFile(file, 'utf8')).toContain('dpapi:');
  const again = await Providers.load(file);
  expect(again.access(id)).toEqual({ kind: 'provider', type: 'openai', baseUrl: `${origin}/v1`, apiKey: KEY });

  const settingsFile = join(folder, 'settings.json');
  await (await Settings.load(settingsFile)).setModel('lauf', 'x');
  expect((await Settings.load(settingsFile)).models).toEqual({ chat: null, lauf: 'x' });
});

test('eine Antwort nennt das gewählte und das tatsächliche Modell', async () => {
  const runtime: AgentRuntime = { name: 'SDK mit Copilot Fusion', unavailable: async () => undefined, run: async (task: AgentTask) => { task.onEvent?.({ type: 'model', model: 'gpt-x' }); return { reply: 'Hallo', questions: [], changes: [], sortings: [], drafts: [] }; } };
  const created = await createDemo({ delay: 0, runtime });
  const { id } = await created.conversations.start({ kind: 'sonst' }, { text: 'Hi', context: [] });
  await expect.poll(() => created.conversations.list().find((entry) => entry.id === id)!.messages.at(-1)).toMatchObject({ from: 'ki', author: 'SDK mit Copilot Fusion', model: 'gpt-x' });
  created.factory.close();
  await created.conversations.close();
  await rm(created.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
