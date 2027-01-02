import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { AGENT_IDS, AnswerError, ConversationError, ISSUE_TYPES, LANGUAGES, PLANNING_MODES, STATUSES } from '@factory/workflow';
import type { RunState } from '@factory/workflow';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { LiveRun } from './agui.ts';
import type { Conversations } from './conversations.ts';
import { RuleError } from './factory.ts';
import type { Factory } from './factory.ts';
import type { PullRequests } from './pull-requests.ts';
import type { Specification } from './spec.ts';

const title = z.string().trim().min(1, 'Der Titel fehlt.').max(256);
const body = z.string().max(65_000);
const number = z.coerce.number().int().positive();

const parent = z.number().int().positive().nullable();
const newTicket = z.object({ type: z.enum(ISSUE_TYPES).nullable(), title, body, parent });
const accept = z.object({ type: z.enum(ISSUE_TYPES, 'Wähle einen Typ.'), parent });
const reject = z.object({ reason: z.string().trim().min(1, 'Die Begründung fehlt.').max(4000) });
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
const line = z.number().int().positive();
const point = z.object({ side: z.enum(['LEFT', 'RIGHT']), line });
const diffLines = z.object({ path: z.string().min(1).max(1000), from: point, to: point });
const head = z.string().regex(/^[0-9a-f]{40}$/, 'Der Stand des Pull Requests fehlt.');
const contextRef = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('seite'), id: z.string().regex(/^[A-Z]+-\d+$/), lines: z.object({ from: line, to: line }).nullable() }),
  z.object({ kind: z.literal('pull-request'), number: line, lines: diffLines.nullable(), head: head.optional() }),
  z.object({ kind: z.literal('ticket'), number: line, marked: z.object({ section: z.string().max(200).nullable(), text: z.string().trim().min(1).max(4000) }).nullable().optional() }),
]);
const view = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inbox') }),
  z.object({ kind: z.literal('ticket'), number: line }),
  z.object({ kind: z.literal('seite'), id: z.string().regex(/^[A-Z]+-\d+$/) }),
  z.object({ kind: z.literal('pull-request'), number: line }),
  z.object({ kind: z.literal('sonst') }),
]);
const remark = z.string().trim().max(60_000);
const review = z.object({
  event: z.enum(['freigeben', 'änderungen', 'kommentar']), body: remark, head,
  comments: z.array(z.object({ lines: diffLines, body: remark.min(1, 'Der Kommentar fehlt.') })).max(100),
});
/** Was die Factory aus einer AG-UI-Anfrage nutzt. Den Verlauf führt der Server, daher zählt nur die letzte Nachricht. */
const runInput = z.object({
  threadId: z.uuid('Ungültige Gesprächs-ID.'),
  messages: z.array(z.looseObject({ role: z.string() })).min(1, 'Die Nachricht fehlt.').transform((all) => all.at(-1)!).pipe(z.object({ role: z.literal('user'), content: text })),
  /** AG-UI kennt Kontext als Text. Hier ist er JSON mit einem Verweis, den Inhalt liest der Server selbst. */
  context: z.array(z.object({ value: z.string().transform((value, check) => { try { return JSON.parse(value) as unknown; } catch { check.addIssue('Der Kontext ist kein JSON.'); return z.NEVER; } }).pipe(contextRef) })).max(20, 'Zu viel Kontext.').default([]),
  /** Die Ansicht zählt nur beim Beginn. `agent` ist die ausdrückliche Wahl der Person, der Server prüft sie gegen die Ansicht. */
  forwardedProps: z.object({ view: view.optional(), agent: z.enum(AGENT_IDS).optional() }).nullish(),
});
const settle = z.object({
  ids: z.array(z.uuid()).min(1).max(100),
  action: z.enum(['übernehmen', 'verwerfen']),
  /** Die Fassung der Person, nur bei einem einzelnen Ticketentwurf. */
  edited: z.object({ title: title.regex(/^[^\r\n]*$/, 'Der Titel muss einzeilig sein.'), body: z.string().trim().min(1, 'Der Text fehlt.').max(60_000) }).optional(),
});

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

/** Nur für Loopback gedacht: `listen` immer mit 127.0.0.1 aufrufen. */
export async function createServer(factory: Factory, specification: Specification, webRoot: string, conversations: Conversations, pulls: PullRequests): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 256 * 1024, forceCloseConnections: true });

  // Loopback allein schützt nicht vor fremden Webseiten im selben Browser:
  // Der Host verhindert DNS-Rebinding, Origin und eigener Header verhindern CSRF.
  app.addHook('onRequest', async (request, reply) => {
    const host = request.headers.host ?? '';
    const origin = request.headers.origin;
    const foreign = !LOOPBACK.test(host) || (origin !== undefined && origin !== `http://${host}`);
    const writing = request.method !== 'GET' && request.method !== 'HEAD';
    if (foreign || (writing && request.headers['x-factory'] !== '1')) return reply.code(403).send({ error: 'Anfrage von außerhalb des Dashboards abgelehnt.' });
    // Bilder aus GitHub: Screenshots in Pull Requests liegen dort.
    reply.headers({
      'content-security-policy': "default-src 'self'; img-src 'self' data: https://github.com https://*.githubusercontent.com; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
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
  app.post<WithNumber>('/api/tickets/:number/accept', async (request) => {
    const input = accept.parse(request.body);
    await factory.acceptTicket(number.parse(request.params.number), input.type, input.parent);
    return {};
  });
  app.post<WithNumber>('/api/tickets/:number/reject', async (request) => {
    await factory.rejectTicket(number.parse(request.params.number), reject.parse(request.body).reason);
    return {};
  });
  app.post<WithNumber>('/api/features/:number/start', (request) => factory.startFeature(number.parse(request.params.number), start.parse(request.body ?? {}).planning));
  app.post<WithNumber>('/api/bugs/:number/start', (request) => factory.startBug(number.parse(request.params.number), start.parse(request.body ?? {}).planning));
  app.post<WithNumber>('/api/chores/:number/start', (request) => factory.startChore(number.parse(request.params.number), start.parse(request.body ?? {}).planning));
  app.get<WithNumber>('/api/features/:number/pull-request', async (request) => ({ pullRequest: await factory.pullRequest(number.parse(request.params.number)) }));

  // Review und Merge löst nur die Person über die Oberfläche aus. Die KI hat keinen Weg hierher.
  app.get('/api/pull-requests', () => pulls.list());
  app.get<WithNumber>('/api/pull-requests/:number', (request) => pulls.get(number.parse(request.params.number)));
  app.post<WithNumber>('/api/pull-requests/:number/reviews', async (request) => {
    await pulls.review(number.parse(request.params.number), review.parse(request.body));
    return {};
  });
  app.post<{ Params: { number: string; comment: string } }>('/api/pull-requests/:number/comments/:comment/replies', async (request) => {
    await pulls.reply(number.parse(request.params.number), number.parse(request.params.comment), z.object({ body: remark.min(1, 'Die Antwort fehlt.') }).parse(request.body).body);
    return {};
  });
  app.post<WithNumber>('/api/pull-requests/:number/merge', async (request) => {
    const input = z.object({ head, exception: z.boolean() }).parse(request.body);
    await pulls.merge(number.parse(request.params.number), input.head, input.exception);
    return {};
  });

  app.post<{ Params: { id: string } }>('/api/runs/:id/cancel', async (request) => {
    await factory.cancel(request.params.id);
    return {};
  });
  app.post<{ Params: { id: string; request: string } }>('/api/runs/:id/answers/:request', async (request) => {
    await factory.answer(request.params.id, request.params.request, answer.parse(request.body));
    return {};
  });

  type WithId = { Params: { id: string } };
  const streamLive = (live: LiveRun, reply: FastifyReply) => {
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    // Schließt jemand das Fenster, arbeitet die KI weiter. Abbrechen ist eine eigene Aktion.
    const unsubscribe = live.subscribe((event) => (event ? reply.raw.write(`data: ${JSON.stringify(event)}\n\n`) : reply.raw.end()));
    reply.raw.on('close', unsubscribe);
    return reply;
  };
  /** Endpunkt nach AG-UI: nimmt `RunAgentInput` und antwortet mit dem Strom der Ereignisse. Eine neue `threadId` beginnt ein Gespräch. */
  app.post('/api/agui', async (request, reply) => {
    const { threadId, messages, context, forwardedProps } = runInput.parse(request.body);
    const said = { text: messages.content, context: context.map((entry) => entry.value), agent: forwardedProps?.agent };
    if (conversations.has(threadId)) await conversations.say(threadId, said);
    else await conversations.start(forwardedProps?.view ?? { kind: 'sonst' }, said, threadId);
    return streamLive(conversations.live(threadId)!, reply);
  });
  /** Für ein Fenster, das später dazukommt: dieselben Ereignisse von Anfang an. */
  app.get<WithId>('/api/agui/:id', (request, reply) => {
    const live = conversations.live(request.params.id);
    return live && !live.done ? streamLive(live, reply) : reply.code(204).send();
  });
  app.post<{ Params: { id: string; action: string } }>('/api/conversations/:id/:action', async (request) => {
    const { id } = request.params;
    const action = z.enum(['retry', 'stop']).parse(request.params.action);
    if (action === 'retry') await conversations.retry(id);
    else conversations.stop(id);
    return {};
  });
  /** Der einzige Weg, auf dem ein Vorschlag geschrieben wird. Den Inhalt kennt der Server schon, nur ein Entwurf lässt sich anpassen. */
  app.post<WithId>('/api/conversations/:id/proposals', (request) => {
    const { ids, action, edited } = settle.parse(request.body);
    return conversations.settle(request.params.id, ids, action, edited);
  });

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
