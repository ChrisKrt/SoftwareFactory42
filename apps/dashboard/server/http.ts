import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { AnswerError, ConversationError, ISSUE_TYPES, LANGUAGES, PLANNING_MODES, STATUSES } from '@factory/workflow';
import type { RunState } from '@factory/workflow';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Conversations } from './conversations.ts';
import { RuleError } from './factory.ts';
import type { Factory } from './factory.ts';
import type { Specification } from './spec.ts';

const title = z.string().trim().min(1, 'Der Titel fehlt.').max(256);
const body = z.string().max(65_000);
const number = z.coerce.number().int().positive();

const newTicket = z.object({ type: z.enum(ISSUE_TYPES), title, body, parent: z.number().int().positive().nullable() });
const change = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('status'), status: z.enum(STATUSES) }),
  z.object({ kind: z.literal('sprint'), sprint: z.string().nullable() }),
  z.object({ kind: z.literal('assignees'), assignees: z.array(z.string().regex(/^[a-zA-Z0-9-]+$/, 'Ungültiger GitHub-Name.')).max(10) }),
  z.object({ kind: z.literal('content'), title, body }),
]);
const start = z.object({ planning: z.enum(PLANNING_MODES, 'Diesen Umfang der Planung gibt es nicht.').optional() });
const answer = z.union([
  z.object({ kind: z.literal('shell'), allow: z.boolean() }),
  z.object({ kind: z.literal('entscheidung'), text: z.string().max(4000) }),
  z.object({ kind: z.literal('findings'), decision: z.literal('akzeptieren'), reason: z.string().max(2000) }),
  z.object({ kind: z.literal('findings'), decision: z.literal('beheben') }),
]);
const text = z.string().trim().min(1, 'Die Nachricht fehlt.').max(8000, 'Die Nachricht ist zu lang.');
const newConversation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('refinement'), ticket: z.number().int().positive(), text }),
  z.object({ kind: z.literal('diskussion'), page: z.string().regex(/^[A-Z]+-\d+$/).nullable(), text }),
]);
const note = z.object({ title: z.string().trim().min(1, 'Der Titel fehlt.').max(120).regex(/^[^\r\n]*$/, 'Der Titel muss einzeilig sein.'), markdown: z.string().trim().min(1, 'Der Text fehlt.').max(60_000) });

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};

const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

/** Nur für Loopback gedacht: `listen` immer mit 127.0.0.1 aufrufen. */
export async function createServer(factory: Factory, specification: Specification, webRoot: string, conversations: Conversations): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 256 * 1024, forceCloseConnections: true });

  // Loopback allein schützt nicht vor fremden Webseiten im selben Browser:
  // Der Host verhindert DNS-Rebinding, Origin und eigener Header verhindern CSRF.
  app.addHook('onRequest', async (request, reply) => {
    const host = request.headers.host ?? '';
    const origin = request.headers.origin;
    const foreign = !LOOPBACK.test(host) || (origin !== undefined && origin !== `http://${host}`);
    const writing = request.method !== 'GET' && request.method !== 'HEAD';
    if (foreign || (writing && request.headers['x-factory'] !== '1')) return reply.code(403).send({ error: 'Anfrage von außerhalb des Dashboards abgelehnt.' });
    reply.headers({
      'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send({ error: error.issues.map((issue) => issue.message).join(' ') });
    if (error instanceof RuleError || error instanceof AnswerError || error instanceof ConversationError) return reply.code(409).send({ error: error.message });
    const status = (error as { statusCode?: number }).statusCode;
    return reply.code(status && status < 500 ? status : 502).send({ error: (error as Error).message });
  });

  type WithNumber = { Params: { number: string } };
  app.get('/api/overview', () => factory.overview());
  app.put('/api/language', async (request) => {
    await factory.setLanguage(z.object({ language: z.enum(LANGUAGES) }).parse(request.body).language);
    return { language: factory.language };
  });
  app.post('/api/tickets', (request) => factory.createTicket(newTicket.parse(request.body)));
  app.patch<WithNumber>('/api/tickets/:number', async (request) => {
    const id = number.parse(request.params.number);
    const input = change.parse(request.body);
    if (input.kind === 'status') await factory.changeStatus(id, input.status);
    else if (input.kind === 'sprint') await factory.changeSprint(id, input.sprint);
    else if (input.kind === 'assignees') await factory.assign(id, input.assignees);
    else await factory.editContent(id, { title: input.title, body: input.body });
    return {};
  });
  app.post<WithNumber>('/api/tickets/:number/obsolete', async (request) => ({
    replacement: await factory.markObsolete(number.parse(request.params.number), z.object({ copy: z.boolean() }).parse(request.body).copy),
  }));
  app.post<WithNumber>('/api/features/:number/start', (request) => factory.startFeature(number.parse(request.params.number), start.parse(request.body ?? {}).planning));
  app.post<WithNumber>('/api/features/:number/complete', (request) => factory.completeFeature(number.parse(request.params.number)));
  app.get<WithNumber>('/api/features/:number/pull-request', async (request) => ({ pullRequest: await factory.pullRequest(number.parse(request.params.number)) }));

  app.post<{ Params: { id: string } }>('/api/runs/:id/cancel', async (request) => {
    await factory.cancel(request.params.id);
    return {};
  });
  app.post<{ Params: { id: string; request: string } }>('/api/runs/:id/answers/:request', async (request) => {
    await factory.answer(request.params.id, request.params.request, answer.parse(request.body));
    return {};
  });

  type WithId = { Params: { id: string } };
  app.post('/api/conversations', (request) => {
    const input = newConversation.parse(request.body);
    return input.kind === 'refinement' ? conversations.startRefinement(input.ticket, input.text) : conversations.startDiscussion(input.page, input.text);
  });
  app.post<WithId>('/api/conversations/:id/messages', async (request) => {
    await conversations.say(request.params.id, z.object({ text }).parse(request.body).text);
    return {};
  });
  app.post<{ Params: { id: string; action: string } }>('/api/conversations/:id/:action', async (request) => {
    const { id } = request.params;
    const action = z.enum(['retry', 'stop', 'end', 'note']).parse(request.params.action);
    if (action === 'retry') conversations.retry(id);
    else if (action === 'stop') conversations.stop(id);
    else if (action === 'end') await conversations.end(id);
    else conversations.draftNote(id);
    return {};
  });
  app.post<WithId>('/api/conversations/:id/pull-request', (request) => conversations.submitNote(request.params.id, note.parse(request.body)));

  app.get('/api/events', (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    const send = (event: string, value: unknown) => reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`);
    send('runs', factory.runs());
    send('conversations', conversations.list());
    const unsubscribeConversations = conversations.subscribe((state) => send('conversation', state));
    const pending = new Map<string, RunState>();
    let timer: NodeJS.Timeout | null = null;
    const unsubscribe = factory.subscribe((state) => {
      pending.set(state.id, state);
      timer ??= setTimeout(() => {
        timer = null;
        for (const entry of pending.values()) send('run', entry);
        pending.clear();
      }, 50);
    });
    const ping = setInterval(() => reply.raw.write(': ping\n\n'), 20_000);
    request.raw.on('close', () => {
      unsubscribe();
      unsubscribeConversations();
      clearInterval(ping);
      if (timer) clearTimeout(timer);
    });
  });

  app.get<{ Querystring: { q?: string } }>('/api/spec', (request) => specification.search(String(request.query.q ?? '')));
  app.get<{ Params: { id: string } }>('/api/spec/:id', async (request, reply) => (await specification.page(request.params.id)) ?? reply.code(404).send({ error: 'Diese Seite gibt es nicht.' }));

  // Feste Liste statt Pfade aus der Anfrage: So kann keine Anfrage aus dem Ordner ausbrechen.
  const files = await readdir(webRoot, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of files.filter((file) => file.isFile())) {
    const file = join(entry.parentPath, entry.name);
    const url = `/${relative(webRoot, file).split(sep).join('/')}`;
    const handler = async (_request: unknown, reply: { type(value: string): { send(value: unknown): unknown } }) => reply.type(TYPES[extname(file)] ?? 'application/octet-stream').send(await readFile(file));
    app.get(url, handler);
    if (url === '/index.html') app.get('/', handler);
  }
  return app;
}
