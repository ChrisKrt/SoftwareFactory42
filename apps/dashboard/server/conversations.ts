import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  AGENTS, Conversation, ConversationError, VIOLATED_HEADING, agentsFor, chatPrompt, chatSchema, checkChange, creationParent, familyOf, inInbox, isOutdated, jsonSchema, keepSecurity, latestSortings, needsSecurity,
  refinementScope, sameContent, sections, securityPrompt, securitySchema, violatedBy, withSections, withSecurity, SECURITY_HEADINGS,
} from '@factory/workflow';
import type {
  AgentEvent, AgentId, AgentPhase, AgentRuntime, Answer, ChatAnswer, Content, ContextContent, ContextRef, ConversationMessage, ConversationState, DiffLines, Proposal, ProposalContent, ProposalKind, ProposedChange, Rejection, Ticket, TicketRef, View,
} from '@factory/workflow';
import type { z } from 'zod';
import { LiveRun, splitSurfaces } from './agui.ts';
import type { Backlog } from './backlog.ts';
import { ConversationStore } from './conversation-store.ts';
import type { Factory } from './factory.ts';
import { lookupTools } from './lookup.ts';
import type { Models } from './models.ts';
import { git, projectInstructions, projectRules } from './git.ts';
import type { PullRequests } from './pull-requests.ts';
import type { Specification } from './spec.ts';

export interface ConversationsOptions {
  root: string;
  worktrees: string;
  /** Ordner für gespeicherte Gespräche. */
  storage: string;
  backlog: Backlog;
  models: Models;
  factory: Factory;
  specification: Specification;
  pulls: PullRequests;
}

interface Entry {
  conversation: Conversation;
  /** Feature, zu dem gerade eine Antwort entsteht. So lange darf dafür kein Run starten. */
  answering: number | null;
  /** Die Person übernimmt oder verwirft gerade Vorschläge. */
  settling: boolean;
  live: LiveRun | null;
  work: Promise<void>;
}

/** Verweis aus der Oberfläche. Titel ergänzt der Server. */
export type ContextInput =
  | { kind: 'seite'; id: string; lines: { from: number; to: number } | null }
  | { kind: 'pull-request'; number: number; lines: DiffLines | null; head?: string }
  | { kind: 'ticket'; number: number; marked?: { section: string | null; text: string } | null };

export interface Said {
  text: string;
  context: ContextInput[];
  /** Von der Person gewählter Agent. Ohne Angabe antwortet der voreingestellte der Ansicht. */
  agent?: AgentId | undefined;
}

/** So viele Tickets der Inbox liest der Agent je Antwort vollständig. Anlegen kann sie in einem öffentlichen Repository jeder. */
const MAX_INBOX = 30;
/** So viele Experten arbeiten zugleich. */
const MAX_EXPERTS = 3;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** Gleicht Leerraum zwischen Abschnitten an, damit er nicht als Änderung zählt. */
const normal = ({ title, body }: Content): Content => ({ title: title.trim(), body: withSections(body, new Map()) });
const list = (numbers: readonly number[]) => numbers.map((number) => `#${number}`).join(', ');

/** Ein Agent im Lauf einer Antwort. */
interface Session {
  entry: Entry;
  runtime: AgentRuntime;
  folder: string;
  signal: AbortSignal;
  tickets: Ticket[];
}

/**
 * Gespräche mit den Agenten, je Ansicht des Dashboards. Die KI liest nur und macht Vorschläge nach Schema.
 * Tickets schreibt ausschließlich diese Klasse, und nur, wenn die Person einen Vorschlag übernimmt (CC-003).
 */
export class Conversations {
  readonly #options: ConversationsOptions;
  readonly #entries = new Map<string, Entry>();
  readonly #listeners = new Set<(state: ConversationState) => void>();
  readonly #store: ConversationStore;
  /** Features, deren Tickets gerade geschrieben werden. */
  readonly #writing = new Map<number, number>();
  readonly #cleanups = new Set<Promise<void>>();
  #leftovers: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(options: ConversationsOptions) {
    this.#options = options;
    this.#store = new ConversationStore(join(options.storage, basename(options.root)));
    options.factory.guardStart((feature) => {
      if (this.#writing.has(feature)) return `Zu #${feature} wird gerade ein Vorschlag übernommen. Versuche es gleich noch einmal.`;
      return [...this.#entries.values()].some((entry) => entry.answering === feature) ? `Zu #${feature} antwortet gerade ein Agent im Chat. Warte die Antwort ab oder brich sie ab.` : null;
    });
  }

  /** Holt die Gespräche früherer Läufe zurück. */
  async restore(): Promise<void> {
    for (const state of await this.#store.load()) this.#add(state.id, state.view, state.title, state.startedBy, state.commit, state);
  }

  /**
   * Löscht Arbeitskopien, die nach einem harten Ende liegen geblieben sind. Erst aufrufen, wenn der Port belegt ist:
   * Ein zweiter Start neben einem laufenden Dashboard nähme dessen KI sonst die Arbeitskopie weg.
   */
  removeLeftovers(): Promise<void> {
    this.#leftovers = (async () => {
      const { root } = this.#options;
      const folder = this.#worktrees;
      // Nur was Git als Arbeitskopie dieses Repositories kennt. Ein gleichnamiger Checkout teilt sich den Ordner.
      const known = new Set((await git(root, ['worktree', 'list', '--porcelain'])).split(/\r?\n/).filter((line) => line.startsWith('worktree ')).map((line) => line.split('/').at(-1)));
      const names = (await readdir(folder).catch(() => [])).filter((name) => /^gespraech-[0-9a-f]{8}$/.test(name) && known.has(name));
      for (const name of names) await this.#removeWorktree(join(folder, name));
    })().catch((error: unknown) => console.warn(`Alte Arbeitskopien ließen sich nicht aufräumen: ${message(error)}`));
    return this.#leftovers;
  }

  list(): ConversationState[] {
    return [...this.#entries.values()].map(({ conversation }) => conversation.state).reverse();
  }

  subscribe(listener: (state: ConversationState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  has(id: string): boolean {
    return this.#entries.has(id);
  }

  /** Die laufende oder letzte Antwort zum Mitlesen. */
  live(id: string): LiveRun | null {
    return this.#entry(id).live;
  }

  async start(view: View, said: Said, id = randomUUID() as string): Promise<ConversationState> {
    const { backlog, root } = this.#options;
    this.#runtime();
    const [login, commit, context, { agent, family }] = await Promise.all([backlog.login(), git(root, ['rev-parse', 'HEAD']), this.#refs(said.context), this.#agent(view, said)]);
    this.#open();
    if (this.#entries.has(id)) throw new ConversationError('Dieses Gespräch gibt es schon.');
    const line = said.text.split('\n')[0]!;
    const entry = this.#add(id, view, line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line, login, commit);
    this.#run(entry, family, () => entry.conversation.say(said.text, login, agent, context));
    return entry.conversation.state;
  }

  #add(id: string, view: View, title: string, startedBy: string, commit: string, restored?: ConversationState): Entry {
    const { models } = this.#options;
    const entry: Entry = {
      answering: null, settling: false, live: null, work: Promise.resolve(),
      conversation: new Conversation({
        id, view, title, startedBy, commit, agent: () => { const runtime = models.runtime('chat'); return typeof runtime === 'string' ? '' : runtime.name; },
        ...(restored ? { restored } : {}),
        respond: (messages, signal) => this.#respond(entry, messages, signal),
        onChange: (state) => {
          this.#store.save(state);
          this.#listeners.forEach((listener) => listener(state));
        },
      }),
    };
    this.#entries.set(id, entry);
    return entry;
  }

  get #worktrees(): string {
    return join(this.#options.worktrees, basename(this.#options.root));
  }

  #runtime(): AgentRuntime {
    const runtime = this.#options.models.runtime('chat');
    if (typeof runtime === 'string') throw new ConversationError(`Es ist keine Agentenruntime verfügbar: ${runtime}`);
    return runtime;
  }

  /** Bestimmt den Agenten aus Ansicht und Markierung. Der Inhalt von Tickets und Seiten spielt dabei keine Rolle. */
  async #agent(view: View, { agent, context }: Said): Promise<{ agent: AgentId; family: number | null }> {
    const { backlog, specification, pulls } = this.#options;
    let ticket: Ticket | undefined;
    let section: string | null = null;
    if (view.kind === 'ticket') {
      ticket = (await backlog.list()).find((entry) => entry.number === view.number);
      if (!ticket) throw new ConversationError(`Ticket #${view.number} gibt es nicht.`);
      for (const ref of context) if (ref.kind === 'ticket' && ref.number === view.number && ref.marked) section = ref.marked.section;
    } else if (view.kind === 'seite' && !(await specification.page(view.id))) throw new ConversationError(`Die Seite ${view.id} gibt es nicht.`);
    // Ältere Pull Requests fehlen in der Liste.
    else if (view.kind === 'pull-request' && !(await pulls.list()).some((pull) => pull.number === view.number)) await pulls.get(view.number);
    const possible = agentsFor(view, ticket, section);
    if (agent && !possible.includes(agent)) throw new ConversationError(`Der Agent „${AGENTS[agent].title.de}“ passt nicht zu dieser Ansicht.`);
    return { agent: agent ?? possible[0]!, family: ticket ? familyOf(ticket) : null };
  }

  async say(id: string, said: Said): Promise<void> {
    const entry = this.#entry(id);
    const [login, context, { agent, family }] = await Promise.all([this.#options.backlog.login(), this.#refs(said.context), this.#agent(entry.conversation.state.view, said)]);
    this.#run(entry, family, () => entry.conversation.say(said.text, login, agent, context));
  }

  async retry(id: string): Promise<void> {
    const entry = this.#entry(id);
    const { family } = await this.#agent(entry.conversation.state.view, { text: '', context: [] });
    this.#run(entry, family, () => entry.conversation.retry());
  }

  stop(id: string): void {
    this.#entry(id).conversation.stop();
  }

  async #removeWorktree(folder: string): Promise<void> {
    // Unter Windows hält der beendete Agent den Ordner noch kurz fest, daher mit Wiederholung statt „git worktree remove“.
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    await git(this.#options.root, ['worktree', 'prune']).catch(() => {});
  }

  /** Bricht laufende Antworten ab und entfernt die Arbeitskopien. Die Gespräche gehen nach dem nächsten Start weiter. */
  async close(): Promise<void> {
    this.#closed = true;
    await this.#leftovers;
    for (const entry of this.#entries.values()) entry.conversation.stop();
    await Promise.all([...this.#entries.values()].map((entry) => entry.work));
    await Promise.all(this.#cleanups);
    await this.#store.flush();
  }

  #open(): void {
    if (this.#closed) throw new ConversationError('Das Dashboard wird beendet.');
  }

  /** Regelverstöße gehen sofort an den Aufrufer, die Antwort der KI kommt später über `subscribe`. */
  #run(entry: Entry, family: number | null, action: () => Promise<void>): void {
    this.#open();
    if (entry.conversation.state.status !== 'bereit') throw new ConversationError('Die KI antwortet noch.');
    if (entry.settling) throw new ConversationError('Ein Vorschlag wird gerade übernommen.');
    const live = new LiveRun(entry.conversation.state.id, randomUUID());
    entry.live = live;
    entry.answering = family;
    entry.work = action().finally(() => {
      entry.answering = null;
      live.finish(entry.conversation.state);
    });
  }

  // Antwort

  /** Die Arbeitskopie ist ein sauberer Stand aus Git: Im Checkout der Person könnten Zugangsdaten oder Entwürfe liegen. Sie lebt nur, solange die Antwort entsteht. */
  async #respond(entry: Entry, messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer> {
    const { root, backlog } = this.#options;
    const runtime = this.#runtime();
    const folder = join(this.#worktrees, `gespraech-${randomUUID().slice(0, 8)}`);
    await this.#leftovers;
    try {
      const commit = await git(root, ['rev-parse', 'HEAD']);
      await mkdir(this.#worktrees, { recursive: true });
      await git(root, ['worktree', 'add', '--quiet', '--detach', folder, commit]);
      entry.conversation.setCommit(commit);
      return await this.#answer({ entry, runtime, folder, signal, tickets: await backlog.list() }, messages);
    } finally {
      const cleanup = this.#removeWorktree(folder).finally(() => this.#cleanups.delete(cleanup));
      this.#cleanups.add(cleanup);
    }
  }

  async #answer(session: Session, messages: readonly ConversationMessage[]): Promise<Answer> {
    const { entry, tickets } = session;
    const { view } = entry.conversation.state;
    const agent = messages.at(-1)!.agent ?? 'allgemein';
    const topic = view.kind === 'ticket' ? tickets.find((ticket) => ticket.number === view.number) ?? null : null;
    if (view.kind === 'ticket' && !topic) throw new Error(`#${view.number} gibt es nicht mehr.`);
    const notices: string[] = [];
    const inbox = agent === 'inbox' ? this.#inbox(topic, tickets, notices) : [];
    const prompt = chatPrompt({ agent, view, topic, tickets, inbox, context: await this.#context(messages), messages, language: this.#options.factory.language });
    const reply = await this.#ask(session, agent === 'refinement' || agent === 'security' ? 'refinement' : 'diskussion', AGENTS[agent].title.de, prompt, chatSchema, (event) => entry.live?.on(event));
    const { text, surfaces, problems } = splitSurfaces(reply.reply);
    const rejected: Rejection[] = problems.map((reason) => ({ target: 'Formular der KI', reason: `Es ist ungültig und wird nicht gezeigt. ${reason}` }));
    const proposals = await this.#proposals(session, agent, topic, inbox, reply, messages, rejected, notices);
    const sources = await this.#sources(text, rejected);
    return { text, questions: reply.questions, sources, proposals, rejected, surfaces, notices, steps: entry.live?.steps ?? [], model: entry.live?.model ?? null };
  }

  /** Zuerst die Tickets ohne gültige Einordnung: So kommt beim nächsten Durchgang der Rest dran. */
  #inbox(topic: Ticket | null, tickets: readonly Ticket[], notices: string[]): Ticket[] {
    if (topic) return inInbox(topic) ? [topic] : [];
    const sorted = latestSortings(this.list());
    const done = (ticket: Ticket) => { const known = sorted.get(ticket.number); return known !== undefined && !isOutdated(known.sorting, ticket); };
    const all = tickets.filter(inInbox);
    const chosen = [...all.filter((ticket) => !done(ticket)), ...all.filter(done)].slice(0, MAX_INBOX);
    if (chosen.length < all.length) notices.push(`Die Inbox hat ${all.length} Tickets. Vollständig gelesen hat der Agent ${chosen.length}, von den übrigen kennt er nur den Titel.`);
    return chosen;
  }

  async #ask<T extends z.ZodType>({ entry, runtime, folder, signal }: Session, phase: AgentPhase, role: string, prompt: string, schema: T, onEvent: (event: AgentEvent) => void): Promise<z.infer<T>> {
    const { root, backlog, pulls } = this.#options;
    const { commit } = entry.conversation.state;
    const [instructions, rules] = await Promise.all([projectInstructions(root, commit), projectRules(root, commit)]);
    // Ein Abbruch davor erreicht die Runtime nicht mehr, sie liefe sonst ohne Ende.
    signal.throwIfAborted();
    const result = await runtime.run({
      phase, role, worktree: folder, prompt, instructions, rules, signal, onEvent,
      outputSchema: jsonSchema(schema),
      tools: lookupTools(backlog, pulls),
      confirmShell: async () => false,
    });
    signal.throwIfAborted();
    const parsed = schema.safeParse(result);
    if (!parsed.success) throw new Error(`Die Antwort der KI ist unvollständig: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
    return parsed.data;
  }

  /** Nur Arten, die es in der Spezifikation gibt: „ISO-8601“ ist kein Verweis. */
  async #sources(text: string, rejected: Rejection[]): Promise<string[]> {
    const known = new Set((await this.#options.specification.search('')).map((hit) => hit.id));
    const kinds = new Set([...known].map((id) => id.split('-')[0]));
    const named = [...new Set([...text.matchAll(/\b([A-Z]+)-\d{3}\b/g)].filter((match) => kinds.has(match[1]!)).map((match) => match[0]))];
    for (const source of named) if (!known.has(source)) rejected.push({ target: `Quelle ${source}`, reason: 'Diese Seite gibt es nicht. Prüfe die Aussage selbst.' });
    return named.filter((source) => known.has(source));
  }

  // Kontext

  async #refs(context: readonly ContextInput[]): Promise<ContextRef[]> {
    const { specification, backlog, pulls } = this.#options;
    const [tickets, requests] = await Promise.all([context.some((entry) => entry.kind === 'ticket') ? backlog.list() : [], context.some((entry) => entry.kind === 'pull-request') ? pulls.list() : []]);
    return Promise.all(context.map(async (entry): Promise<ContextRef> => {
      // Ältere Pull Requests fehlen in der Liste.
      const found = entry.kind === 'seite' ? await specification.page(entry.id)
        : entry.kind === 'pull-request' ? requests.find((pull) => pull.number === entry.number) ?? await pulls.get(entry.number)
          : tickets.find((ticket) => ticket.number === entry.number);
      if (!found) throw new ConversationError(entry.kind === 'seite' ? `Die Seite ${entry.id} gibt es nicht.` : `Ticket #${(entry as { number: number }).number} gibt es nicht.`);
      return { ...entry, title: found.title };
    }));
  }

  /** Was zur letzten Nachricht der Person gehört, im aktuellen Stand. Inzwischen Gelöschtes fällt weg. */
  async #context(messages: readonly ConversationMessage[]): Promise<ContextContent[]> {
    const { specification, backlog, pulls } = this.#options;
    const refs = messages.findLast((entry) => entry.from === 'person')?.context ?? [];
    const tickets = refs.some((ref) => ref.kind === 'ticket') ? await backlog.list() : [];
    const contents = await Promise.all(refs.map(async (ref): Promise<ContextContent | null> => {
      if (ref.kind === 'ticket') {
        const ticket = tickets.find((entry) => entry.number === ref.number);
        return ticket ? { kind: 'ticket', ticket, marked: ref.marked ?? null } : null;
      }
      if (ref.kind === 'pull-request') return pulls.context(ref.number, ref.head, ref.lines);
      const page = await specification.page(ref.id);
      if (!page) return null;
      const text = ref.lines && page.markdown.split('\n').slice(Math.max(0, ref.lines.from - page.firstLine), Math.max(0, ref.lines.to - page.firstLine + 1)).join('\n');
      return { kind: 'seite', id: page.id, title: page.title, path: page.path, markdown: page.markdown, marked: ref.lines && text ? { ...ref.lines, text } : null };
    }));
    return contents.filter((entry) => entry !== null);
  }

  // Vorschläge der KI prüfen

  async #proposals(session: Session, agent: AgentId, topic: Ticket | null, inbox: readonly Ticket[], reply: ChatAnswer, messages: readonly ConversationMessage[], rejected: Rejection[], notices: string[]): Promise<Proposal[]> {
    const may = (kind: ProposalKind, target: string) => {
      if (AGENTS[agent].may.includes(kind)) return true;
      rejected.push({ target, reason: `${AGENTS[agent].title.de}: Solche Vorschläge gehören nicht zu seiner Aufgabe.` });
      return false;
    };
    const propose = (content: ProposalContent, reason = '', experts: Proposal['experts'] = []): Proposal => ({ id: randomUUID(), state: 'offen', problem: null, result: null, reason, experts, ...content });
    const changes = reply.changes.filter((change) => may(change.number === null ? 'anlegen' : 'ändern', change.number === null ? `Neu: ${change.title}` : `#${change.number}`));
    const sortings = reply.sortings.filter((sorting) => may('einordnen', `#${sorting.number}`));
    return [
      ...(topic ? await this.#changes(session, agent, topic, changes, messages, rejected, notices, propose) : []),
      ...await this.#sortings(session.tickets, inbox, sortings, rejected, notices, propose),
      ...reply.drafts.map((after) => propose({ kind: 'entwurf', after })),
    ];
  }

  async #changes(
    session: Session, agent: AgentId, topic: Ticket, changes: readonly (ProposedChange & { security: boolean })[], messages: readonly ConversationMessage[], rejected: Rejection[], notices: string[],
    propose: (content: ProposalContent, reason: string, experts: Proposal['experts']) => Proposal,
  ): Promise<Proposal[]> {
    const { tickets, signal } = session;
    const seen = agent === 'security' ? [topic] : refinementScope(topic, tickets);
    const feature = tickets.find((ticket) => ticket.number === creationParent(topic, tickets)) ?? null;
    const named = new Set<number>();
    const wanted: { change: (typeof changes)[number]; before: Ticket | null; parent: number | null; after: Content; experts: Proposal['experts']; ask: boolean }[] = [];
    for (const change of changes) {
      const target = change.number === null ? `Neu: ${change.title}` : `#${change.number}`;
      const checked = checkChange(change, topic.number, tickets, seen);
      const problem = 'problem' in checked ? checked.problem : change.number !== null && named.has(change.number) ? 'Zu diesem Ticket gibt es in derselben Antwort schon einen Vorschlag.' : null;
      if (problem !== null || 'problem' in checked) { rejected.push({ target, reason: problem ?? '' }); continue; }
      if (change.number !== null) named.add(change.number);
      const before = 'ticket' in checked ? checked.ticket : null;
      const story = change.type === 'User Story';
      const base = { change, before, parent: 'parent' in checked ? checked.parent : null, experts: [] as Proposal['experts'] };
      // Der Security-Experte ändert nur seine Abschnitte, alle anderen Agenten alles außer diesen.
      if (agent === 'security') wanted.push({ ...base, after: { title: before!.title, body: keepSecurity(before!.body, change.body) }, experts: ['security'], ask: false });
      else wanted.push({ ...base, after: { title: change.title, body: story ? keepSecurity(change.body, before?.body ?? '') : change.body }, ask: story && (change.security || needsSecurity(before, change.body)) });
    }

    const request = messages.at(-1)!.text;
    const open = wanted.filter((entry) => entry.ask);
    const work = async () => {
      for (let next = open.shift(); next; next = open.shift()) {
        const entry = next;
        const target = entry.before ? `#${entry.before.number}` : `„${entry.after.title}“`;
        const known = entry.before ? sections(entry.before.body) : new Map<string, string>();
        const before = SECURITY_HEADINGS.flatMap((heading) => (known.get(heading) ? [`${heading}:\n${known.get(heading)}`] : [])).join('\n\n');
        try {
          entry.after.body = withSecurity(entry.after.body, await this.#expert(session, target, securityPrompt(entry.after, feature, before || null, request, this.#options.factory.language)));
          entry.experts = ['security'];
        } catch (error) {
          if (signal.aborted) throw error;
          notices.push(`Der Security-Experte hat zu ${target} nichts Gültiges geliefert. Abuse Stories und Threat Model ${before ? 'sind unverändert und passen vielleicht nicht mehr zur Story' : 'fehlen noch'}. ${message(error)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: MAX_EXPERTS }, work));

    return wanted.flatMap(({ change, before, parent, after, experts }) => {
      if (!before) return [propose({ kind: 'anlegen', type: change.type, parent, after }, change.reason, experts)];
      if (sameContent(normal(before), normal(after))) return [];
      return [propose({ kind: 'ändern', number: before.number, type: change.type, before: { title: before.title, body: before.body }, after }, change.reason, experts)];
    });
  }

  /** Der Experte arbeitet mit denselben Leserechten wie der Agent, der ihn hinzuzieht. Im Chat erscheint er als Schritt. */
  async #expert(session: Session, target: string, prompt: string) {
    const { live } = session.entry;
    const id = randomUUID();
    live?.on({ type: 'tool', id, name: 'Security-Experte', input: { path: target } });
    let ok = false;
    try {
      const result = await this.#ask(session, 'refinement', AGENTS.security.title.de, prompt, securitySchema, (event) => {
        // Sein Text ist das Ergebnis, nicht die Antwort im Chat.
        if (event.type === 'tool' || event.type === 'tool-end') live?.on({ ...event, id: `${id}-${event.id}` });
      });
      ok = true;
      return result;
    } finally {
      live?.on({ type: 'tool-end', id, ok });
    }
  }

  async #sortings(tickets: readonly Ticket[], inbox: readonly Ticket[], sortings: ChatAnswer['sortings'], rejected: Rejection[], notices: string[], propose: (content: ProposalContent, reason: string) => Proposal): Promise<Proposal[]> {
    if (!sortings.length) return [];
    const violable = await this.#options.factory.violable(tickets);
    const done = new Map<number, ChatAnswer['sortings'][number]>();
    const proposals: Proposal[] = [];
    for (const sorting of sortings) {
      const { number, category, reason } = sorting;
      const ticket = inbox.find((entry) => entry.number === number);
      const other = tickets.find((entry) => entry.number === sorting.duplicateOf);
      const problem = !ticket ? 'Der Agent hat dieses Ticket nicht vollständig gelesen, oder es liegt nicht in der Inbox.'
        : done.has(number) ? 'Zu diesem Ticket gibt es in derselben Antwort schon einen Vorschlag.'
          : category === 'Duplikat' && (!other?.open || other.number === number) ? 'Das genannte andere Ticket gibt es nicht, oder es ist geschlossen.'
            : category === 'Duplikat' && done.get(other!.number)?.category === 'Duplikat' ? `#${other!.number} gilt selbst schon als Duplikat.`
              : ticket.type !== null && category !== 'Offene Frage' && category !== 'Duplikat' && ticket.type !== category ? `Das Ticket hat schon den Typ „${ticket.type}“.` : null;
      if (problem !== null || !ticket) { rejected.push({ target: `#${number}`, reason: problem ?? '' }); continue; }
      done.set(number, sorting);
      const parent = tickets.find((entry) => entry.number === sorting.parent);
      const named = violatedBy({ body: `### ${VIOLATED_HEADING}\n\n${sorting.violates ?? ''}` });
      const violates = category !== 'Bug' ? null : named.stories.find((story) => violable.stories.has(story)) ?? named.qualities.find((quality) => violable.qualities.has(quality)) ?? null;
      proposals.push(propose({
        kind: 'einordnen', number, category, before: { title: ticket.title, body: ticket.body },
        duplicateOf: category === 'Duplikat' ? other!.number : null,
        parent: ['User Story', 'Bug', 'Chore'].includes(category) && parent?.type === 'Feature' && parent.open ? parent.number : null,
        violates: typeof violates === 'number' ? `#${violates}` : violates,
      }, reason));
    }
    const left = inbox.filter((ticket) => !done.has(ticket.number)).map((ticket) => ticket.number);
    if (left.length) notices.push(`Ohne Vorschlag: ${list(left)}.`);
    return proposals;
  }

  // Vorschläge der Person übernehmen oder verwerfen

  /** Ein Regelverstoß bei einem Vorschlag hält die anderen nicht auf. Er steht danach am Vorschlag. */
  async settle(id: string, proposals: readonly string[], action: 'übernehmen' | 'verwerfen', edited?: Content): Promise<{ settled: number; failed: number }> {
    const entry = this.#entry(id);
    const { conversation } = entry;
    this.#open();
    if (conversation.state.status !== 'bereit') throw new ConversationError('Die KI antwortet noch.');
    if (entry.settling) throw new ConversationError('Ein Vorschlag wird gerade übernommen.');
    const find = (proposal: string) => {
      const message = conversation.state.messages.find((candidate) => candidate.proposals.some((known) => known.id === proposal));
      const found = message?.proposals.find((known) => known.id === proposal);
      if (!message || !found) throw new ConversationError('Diesen Vorschlag gibt es nicht.');
      if (found.state !== 'offen') throw new ConversationError(`Dieser Vorschlag ist schon ${found.state}.`);
      return { message, found };
    };
    const ids = [...new Set(proposals)];
    ids.forEach(find);
    if (action === 'verwerfen') {
      for (const proposal of ids) conversation.settle(proposal, { state: 'verworfen', problem: null });
      return { settled: ids.length, failed: 0 };
    }
    entry.settling = true;
    let settled = 0;
    const work = (async () => {
      if (edited && ids.length === 1) conversation.edit(ids[0]!, edited);
      for (const proposal of ids) {
        const { message: origin, found } = find(proposal);
        try {
          const { result, problem = null } = await this.#apply(found, origin);
          conversation.settle(proposal, { state: 'übernommen', problem, result });
          settled++;
        } catch (error) {
          conversation.settle(proposal, { problem: message(error) });
        }
      }
    })().finally(() => { entry.settling = false; });
    // Auch `close` wartet darauf: Ein geschriebenes Ticket soll am Vorschlag stehen.
    entry.work = work.catch(() => {});
    await work;
    return { settled, failed: ids.length - settled };
  }

  /** Prüft gegen den frischen Stand aus GitHub und schreibt genau, was der Vorschlag zeigt. */
  async #apply(proposal: Proposal, origin: ConversationMessage): Promise<{ result: TicketRef | null; problem?: string }> {
    const { backlog, factory } = this.#options;
    const tickets = await backlog.list();
    if (proposal.kind === 'entwurf') {
      const { number, url } = await factory.createTicket({ type: null, title: proposal.after.title, body: `${proposal.after.body.trim()}\n\n---\n${await this.#origin(origin)}`, parent: null });
      return { result: { number, url } };
    }
    if (proposal.kind === 'einordnen') return this.#sort(proposal, tickets);
    const number = proposal.kind === 'ändern' ? proposal.number : proposal.parent;
    const target = tickets.find((ticket) => ticket.number === number);
    if (!target) throw new ConversationError(number === null ? 'Das Feature zu diesem Vorschlag fehlt.' : `#${number} gibt es nicht mehr.`);
    return this.#locked(familyOf(target), async () => {
      const { type, after, reason } = proposal;
      const change = { number: proposal.kind === 'ändern' ? proposal.number : null, type, ...after, reason };
      const checked = checkChange(change, target.number, tickets, proposal.kind === 'ändern' ? [{ ...target, ...proposal.before }] : []);
      if ('problem' in checked) throw new ConversationError(checked.problem);
      if ('parent' in checked) {
        const created = await factory.createTicket({ type, ...after, parent: checked.parent });
        return { result: { number: created.number, url: created.url } };
      }
      await backlog.updateContent(target.number, after);
      return { result: { number: target.number, url: target.url } };
    });
  }

  async #sort(proposal: Extract<Proposal, { kind: 'einordnen' }>, tickets: readonly Ticket[]): Promise<{ result: TicketRef | null; problem?: string }> {
    const { backlog, factory } = this.#options;
    const { number, category, duplicateOf, parent, violates } = proposal;
    const ticket = tickets.find((entry) => entry.number === number);
    if (!ticket || !inInbox(ticket)) throw new ConversationError(`#${number} liegt nicht mehr in der Inbox.`);
    if (isOutdated(proposal, ticket)) throw new ConversationError('Das Ticket hat sich seit dem Vorschlag geändert. Lass es neu einordnen.');
    const result = { number, url: ticket.url };
    if (category === 'Offene Frage') throw new ConversationError('Eine offene Frage bleibt in der Inbox, bis sie beantwortet ist.');
    if (category === 'Duplikat') {
      await factory.closeDuplicate(number, duplicateOf!);
      return { result };
    }
    await factory.acceptTicket(number, category, parent);
    const named = violatedBy(ticket);
    if (violates === null || named.stories.length || named.qualities.length) return { result };
    try {
      await backlog.updateContent(number, { title: ticket.title, body: withSections(ticket.body, new Map([[VIOLATED_HEADING, `- ${violates}`]])) });
      return { result };
    } catch (error) {
      return { result, problem: `Das Ticket liegt im Backlog, aber der Verweis auf ${violates} ließ sich nicht eintragen. ${message(error)}` };
    }
  }

  /** Solange geschrieben wird, startet kein Run zu diesem Feature. Zwischen Prüfung und Sperre darf nichts warten. */
  async #locked<T>(family: number, action: () => Promise<T>): Promise<T> {
    if (this.#options.factory.isBusy(family)) throw new ConversationError(`Zu #${family} läuft ein Run. Übernehmen geht danach wieder.`);
    this.#writing.set(family, (this.#writing.get(family) ?? 0) + 1);
    try {
      return await action();
    } finally {
      const left = this.#writing.get(family)! - 1;
      if (left) this.#writing.set(family, left);
      else this.#writing.delete(family);
    }
  }

  async #origin({ agent, author }: ConversationMessage): Promise<string> {
    const { backlog, factory } = this.#options;
    const login = await backlog.login();
    const name = agent ? `${AGENTS[agent].title[factory.language]}, ${author}` : author;
    return factory.language === 'en' ? `Drafted in chat by: ${name}. Reviewed by: ${login}.` : `Im Chat entworfen von: ${name}. Geprüft von: ${login}.`;
  }

  #entry(id: string): Entry {
    const entry = this.#entries.get(id);
    if (!entry) throw new ConversationError('Dieses Gespräch gibt es nicht.');
    return entry;
  }
}
