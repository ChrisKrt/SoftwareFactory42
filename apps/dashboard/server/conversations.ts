import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  Conversation, ConversationError, checkChange, commitMessage, commitSubject, discussionPrompt, familyOf, jsonSchema, notePrompt, noteSchema, refinementProblem, refinementPrompt, refinementSchema, refinementScope,
} from '@factory/workflow';
import type { AgentPhase, AgentRuntime, Answer, ContextContent, ContextRef, ConversationMessage, ConversationState, ConversationTopic, DiffLines, Note, ProposedChange, PullRequestRef, Rejection, Ticket, TicketChange } from '@factory/workflow';
import type { z } from 'zod';
import { LiveRun, splitSurfaces } from './agui.ts';
import type { Backlog } from './backlog.ts';
import { ConversationStore } from './conversation-store.ts';
import type { FactoryConfig } from './config.ts';
import type { Factory } from './factory.ts';
import type { Models } from './models.ts';
import { GitWorkspace, checkoutState, git, slug } from './git.ts';
import type { Submitter } from './github.ts';
import { describePull } from './pull-requests.ts';
import type { PullRequests } from './pull-requests.ts';
import type { Specification } from './spec.ts';

export interface ConversationsOptions {
  root: string;
  worktrees: string;
  /** Ordner für gespeicherte Gespräche. */
  storage: string;
  config: FactoryConfig;
  backlog: Backlog;
  models: Models;
  submitter: Submitter;
  factory: Factory;
  specification: Specification;
  pulls: PullRequests;
}

interface Entry {
  conversation: Conversation;
  /** Sauberer Stand aus Git. Im Checkout der Person könnten Zugangsdaten oder Entwürfe liegen. */
  folder: string;
  /** Die Arbeitskopie entsteht erst mit der ersten Frage nach dem Start des Dashboards. */
  prepared: boolean;
  /** Feature, für das während des Refinements kein Run starten darf. */
  family: number | null;
  submitting: boolean;
  live: LiveRun | null;
  work: Promise<void>;
}

/** Verweis aus der Oberfläche. Titel ergänzt der Server. */
export type ContextInput = { kind: 'seite'; id: string; lines: { from: number; to: number } | null } | { kind: 'pull-request'; number: number; lines: DiffLines | null } | { kind: 'ticket'; number: number };

export interface Said {
  text: string;
  context: ContextInput[];
}

const INBOX = 'sys42/spec/inbox';
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Refinement und Diskussion der Spezifikation. Die KI liest nur und antwortet nach Schema.
 * Tickets und Notizen schreibt ausschließlich diese Klasse, nachdem die Regeln geprüft sind (CC-003).
 */
export class Conversations {
  readonly #options: ConversationsOptions;
  readonly #entries = new Map<string, Entry>();
  readonly #listeners = new Set<(state: ConversationState) => void>();
  readonly #store: ConversationStore;
  #leftovers: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(options: ConversationsOptions) {
    this.#options = options;
    this.#store = new ConversationStore(join(options.storage, basename(options.root)));
    options.factory.guardStart((feature) => (this.#refining(feature) ? `Zu #${feature} läuft ein Refinement. Beende es, bevor du das Feature startest.` : null));
  }

  /** Holt die Gespräche früherer Läufe zurück. */
  async restore(): Promise<void> {
    for (const { family, state } of await this.#store.load()) this.#add(state.id, state.topic, state.startedBy, state.commit, family, state);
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

  async startRefinement(number: number, said: Said, id = randomUUID() as string): Promise<ConversationState> {
    const { backlog, factory } = this.#options;
    const ticket = (await backlog.list()).find((entry) => entry.number === number);
    if (!ticket) throw new ConversationError(`Ticket #${number} gibt es nicht.`);
    const problem = refinementProblem(ticket);
    if (problem) throw new ConversationError(problem);
    const family = familyOf(ticket);
    return this.#start(id, { kind: 'refinement', ticket: number, title: ticket.title }, said, family, () => {
      if (factory.isBusy(family)) throw new ConversationError(`Zu Feature #${family} läuft ein Run. Refinement ist danach wieder möglich.`);
      if (this.#refining(family)) throw new ConversationError('Zu diesem Feature läuft schon ein Refinement. Beende es zuerst.');
    });
  }

  async startDiscussion(said: Said, id = randomUUID() as string): Promise<ConversationState> {
    const line = said.text.split('\n')[0]!;
    return this.#start(id, { kind: 'diskussion', title: line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line }, said, null, () => {});
  }

  async #start(id: string, topic: ConversationTopic, said: Said, family: number | null, check: () => void): Promise<ConversationState> {
    const { backlog, root } = this.#options;
    this.#runtime();
    const [login, commit, context] = await Promise.all([backlog.login(), git(root, ['rev-parse', 'HEAD']), this.#refs(said.context)]);
    // Zwischen Prüfung und Eintrag darf nichts warten, sonst könnten Refinement und Run zugleich beginnen.
    if (this.#closed) throw new ConversationError('Das Dashboard wird beendet.');
    if (this.#entries.has(id)) throw new ConversationError('Dieses Gespräch gibt es schon.');
    check();
    const entry = this.#add(id, topic, login, commit, family);
    this.#run(entry, () => entry.conversation.say(said.text, login, context));
    return entry.conversation.state;
  }

  #add(id: string, topic: ConversationTopic, startedBy: string, commit: string, family: number | null, restored?: ConversationState): Entry {
    const { models } = this.#options;
    const entry: Entry = {
      folder: join(this.#worktrees, `gespraech-${id.slice(0, 8)}`), prepared: false, family, submitting: false, live: null, work: Promise.resolve(),
      conversation: new Conversation({
        id, topic, startedBy, commit, agent: () => { const runtime = models.runtime('chat'); return typeof runtime === 'string' ? '' : runtime.name; },
        ...(restored ? { restored } : {}),
        respond: async (messages, signal) => (topic.kind === 'refinement' ? this.#refine(entry, this.#runtime(), topic.ticket, messages, signal) : this.#discuss(entry, this.#runtime(), messages, signal)),
        onChange: (state) => {
          this.#store.save({ family, state });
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

  async say(id: string, said: Said): Promise<void> {
    const entry = this.#entry(id);
    const [login, context] = await Promise.all([this.#options.backlog.login(), this.#refs(said.context)]);
    this.#notSubmitting(entry);
    this.#run(entry, () => entry.conversation.say(said.text, login, context));
  }

  retry(id: string): void {
    const entry = this.#entry(id);
    this.#notSubmitting(entry);
    this.#run(entry, () => entry.conversation.retry());
  }

  stop(id: string): void {
    this.#entry(id).conversation.stop();
  }

  async end(id: string): Promise<void> {
    const entry = this.#entry(id);
    this.#notSubmitting(entry);
    entry.conversation.end();
    await this.#release(entry);
  }

  async #release(entry: Entry): Promise<void> {
    await entry.work;
    if (!entry.prepared) return;
    entry.prepared = false;
    await this.#removeWorktree(entry.folder);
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
    for (const entry of this.#entries.values()) {
      entry.conversation.stop();
      await this.#release(entry);
    }
    await this.#store.flush();
  }

  /** Regelverstöße gehen sofort an den Aufrufer, die Antwort der KI kommt später über `subscribe`. */
  #run(entry: Entry, action: () => Promise<void>): void {
    if (this.#closed) throw new ConversationError('Das Dashboard wird beendet.');
    const { status } = entry.conversation.state;
    if (status !== 'bereit') throw new ConversationError(status === 'beendet' ? 'Das Gespräch ist beendet.' : 'Die KI antwortet noch.');
    const live = new LiveRun(entry.conversation.state.id, randomUUID());
    entry.live = live;
    entry.work = action().finally(() => live.finish(entry.conversation.state));
  }

  /** Stellt die Arbeitskopie auf den aktuellen Commit, auch wenn das Gespräch schon länger läuft. */
  async #refresh(entry: Entry): Promise<void> {
    const { conversation, folder } = entry;
    const { root } = this.#options;
    const commit = await git(root, ['rev-parse', 'HEAD']);
    if (!entry.prepared) {
      await this.#leftovers;
      await this.#removeWorktree(folder);
      await mkdir(this.#worktrees, { recursive: true });
      await git(root, ['worktree', 'add', '--quiet', '--detach', folder, commit]);
      entry.prepared = true;
    } else if (commit !== conversation.state.commit) {
      await git(folder, ['checkout', '--quiet', '--detach', commit]);
    }
    conversation.setCommit(commit);
  }

  async #ask(entry: Entry, runtime: AgentRuntime, phase: AgentPhase, prompt: string, signal: AbortSignal, schema: z.ZodType | null = null): Promise<unknown> {
    await this.#refresh(entry);
    // Ein Abbruch davor erreicht die Runtime nicht mehr, sie liefe sonst ohne Ende.
    signal.throwIfAborted();
    const { live } = entry;
    const result = await runtime.run({
      phase,
      role: phase === 'refinement' ? 'Refinement-Agent' : 'Chat',
      worktree: entry.folder,
      prompt,
      outputSchema: schema && jsonSchema(schema),
      signal,
      confirmShell: async () => false,
      onEvent: (event) => live?.on(event),
    });
    signal.throwIfAborted();
    return result;
  }

  async #askFor<T extends z.ZodType>(entry: Entry, runtime: AgentRuntime, phase: AgentPhase, prompt: string, schema: T, signal: AbortSignal): Promise<z.infer<T>> {
    const parsed = schema.safeParse(await this.#ask(entry, runtime, phase, prompt, signal, schema));
    if (!parsed.success) throw new Error(`Die Antwort der KI ist unvollständig: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
    return parsed.data;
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
        return ticket ? { kind: 'ticket', ticket } : null;
      }
      if (ref.kind === 'pull-request') return describePull(await pulls.get(ref.number), ref.lines);
      const page = await specification.page(ref.id);
      if (!page) return null;
      const text = ref.lines && page.markdown.split('\n').slice(Math.max(0, ref.lines.from - page.firstLine), Math.max(0, ref.lines.to - page.firstLine + 1)).join('\n');
      return { kind: 'seite', id: page.id, title: page.title, path: page.path, markdown: page.markdown, marked: ref.lines && text ? { ...ref.lines, text } : null };
    }));
    return contents.filter((entry) => entry !== null);
  }

  // Refinement

  async #refine(entry: Entry, runtime: AgentRuntime, number: number, messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer> {
    const tickets = await this.#options.backlog.list();
    const topic = tickets.find((ticket) => ticket.number === number);
    if (!topic) throw new Error(`#${number} gibt es nicht mehr.`);
    const problem = refinementProblem(topic);
    if (problem) throw new Error(problem);
    const answer = await this.#askFor(entry, runtime, 'refinement', refinementPrompt(topic, tickets, messages, await this.#context(messages), this.#options.factory.language), refinementSchema, signal);
    const changes: TicketChange[] = [];
    const rejected: Rejection[] = [];
    const seen = refinementScope(topic, tickets);
    for (const change of answer.changes) {
      const target = change.number === null ? `Neu: ${change.title}` : `#${change.number}`;
      try {
        if (signal.aborted) throw new Error('Abgebrochen, bevor die Änderung geschrieben war.');
        const applied = await this.#apply(change, number, seen);
        if (!applied) continue;
        changes.push(applied);
        // Ein zweiter Vorschlag zum selben Ticket baut auf dem ersten auf.
        const known = seen.find((ticket) => ticket.number === applied.number);
        if (known) Object.assign(known, applied.after);
      } catch (error) {
        rejected.push({ target, reason: message(error) });
      }
    }
    return { text: answer.reply, questions: answer.questions, sources: [], changes, rejected, surfaces: [], steps: entry.live?.steps ?? [], model: entry.live?.model ?? null };
  }

  /** Prüft gegen den frischen Stand aus GitHub und schreibt dann. null: Der Inhalt ist schon so. */
  async #apply(change: ProposedChange, topic: number, seen: readonly Ticket[]): Promise<TicketChange | null> {
    const { backlog, factory } = this.#options;
    const checked = checkChange(change, topic, await backlog.list(), seen);
    if ('problem' in checked) throw new Error(checked.problem);
    const after = { title: change.title, body: change.body };
    if ('parent' in checked) {
      const { number, url } = await factory.createTicket({ type: change.type, ...after, parent: checked.parent });
      return { number, url, type: change.type, kind: 'erstellt', before: null, after, reason: change.reason };
    }
    const { number, url, title, body } = checked.ticket;
    if (title === after.title && body.trim() === after.body) return null;
    await backlog.updateContent(number, after);
    return { number, url, type: change.type, kind: 'geändert', before: { title, body }, after, reason: change.reason };
  }

  // Diskussion

  async #discuss(entry: Entry, runtime: AgentRuntime, messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer> {
    const answer = await this.#ask(entry, runtime, 'diskussion', discussionPrompt(await this.#context(messages), messages, this.#options.factory.language), signal);
    const { text, surfaces, problems } = splitSurfaces(typeof answer === 'string' ? answer : '');
    if (!text && !surfaces.length) throw new Error('Die KI hat keine Antwort geliefert.');
    // Nur Arten, die es in der Spezifikation gibt: „ISO-8601“ ist kein Verweis.
    const known = new Set((await this.#options.specification.search('')).map((hit) => hit.id));
    const kinds = new Set([...known].map((id) => id.split('-')[0]));
    const named = [...new Set([...text.matchAll(/\b([A-Z]+)-\d{3}\b/g)].filter((match) => kinds.has(match[1]!)).map((match) => match[0]))];
    return {
      text, questions: [], changes: [], surfaces, steps: entry.live?.steps ?? [], model: entry.live?.model ?? null,
      sources: named.filter((source) => known.has(source)),
      rejected: [
        ...named.filter((source) => !known.has(source)).map((source) => ({ target: `Quelle ${source}`, reason: 'Diese Seite gibt es nicht. Prüfe die Aussage selbst.' })),
        ...problems.map((reason) => ({ target: 'Formular der KI', reason: `Es ist ungültig und wird nicht gezeigt. ${reason}` })),
      ],
    };
  }

  /** Lässt die KI das Ergebnis der Diskussion als Notiz entwerfen. Eingereicht wird sie erst durch die Person. */
  draftNote(id: string): void {
    const entry = this.#entry(id);
    const runtime = this.#runtime();
    const { topic, messages, pullRequest } = entry.conversation.state;
    if (topic.kind !== 'diskussion') throw new ConversationError('Nur Diskussionen der Spezifikation ergeben eine Notiz.');
    if (pullRequest) throw new ConversationError('Die Notiz ist schon eingereicht.');
    if (messages.at(-1)?.from !== 'ki') throw new ConversationError('Warte zuerst auf eine Antwort der KI.');
    this.#notSubmitting(entry);
    this.#run(entry, () => entry.conversation.work(async (signal) => {
      entry.conversation.setNote(await this.#askFor(entry, runtime, 'diskussion', notePrompt(await this.#context(messages), messages), noteSchema, signal));
    }));
  }

  /** Reicht die von der Person geprüfte Notiz als PR ein. Auf main landet sie erst mit dem Merge. */
  async submitNote(id: string, note: Note): Promise<PullRequestRef> {
    const entry = this.#entry(id);
    const { conversation } = entry;
    this.#notSubmitting(entry);
    const { status, note: draft, pullRequest, messages } = conversation.state;
    if (!draft || status !== 'bereit') throw new ConversationError('Es gibt keinen Entwurf, der eingereicht werden kann.');
    if (pullRequest) throw new ConversationError('Die Notiz ist schon eingereicht.');
    entry.submitting = true;
    try {
      const { root, worktrees, config, submitter, backlog, factory } = this.#options;
      conversation.setNote(note);
      const [checkout, login] = await Promise.all([checkoutState(root), backlog.login()]);
      // Sonst kämen fremde, noch nicht gepushte Commits mit in den PR.
      if (checkout.problems.length) throw new ConversationError(checkout.problems.join(' '));
      const name = slug(note.title);
      const workspace = await GitWorkspace.create({ root, worktrees, branch: `spec/${name}-${randomUUID().slice(0, 6)}`, commit: checkout.commit, config, credentials: submitter.credentials });
      try {
        const file = `${INBOX}/${new Date().toISOString().slice(0, 10)}-${name}.md`;
        await mkdir(join(workspace.path, INBOX), { recursive: true });
        await writeFile(join(workspace.path, file), `# ${note.title}\n\n${note.markdown.trim()}\n`, { flag: 'wx' });
        // Auch eine Notiz landet auf main nur mit Ticket (CON-004).
        const english = factory.language === 'en';
        const ticket = await factory.createTicket({
          type: 'Chore', title: `${english ? 'Capture note' : 'Notiz aufnehmen'}: ${note.title}`, parent: null,
          body: `### Zweck\n\nErgebnis einer Diskussion als Quelle für die Spezifikation ablegen: \`${file}\``,
        });
        const commit = { type: 'chore' as const, ticket: ticket.number, title: ticket.title };
        const task = english ? 'Add the note to the inbox' : 'Notiz in der Inbox ablegen';
        await workspace.commit(commitMessage({
          ...commit,
          description: english ? 'Adds the outcome of a specification discussion as a source for the next capture.' : 'Legt das Ergebnis einer Diskussion als Quelle für das nächste Capture ab.',
          tasks: [{ number: await backlog.createTask(ticket.number, task), title: task }],
        }));
        await workspace.push();
        const pages = [...new Set(messages.flatMap((entry) => entry.context).flatMap((ref) => (ref.kind === 'seite' ? [`${ref.id} ${ref.title}`] : [])))];
        const about = pages.length ? ` zu ${pages.join(', ')}` : '';
        const created = await submitter.create({
          branch: workspace.branch,
          title: commitSubject(commit),
          body: `Ergebnis einer Diskussion der Spezifikation${about}. Entworfen mit KI (${conversation.state.messages.at(-1)?.author}), geprüft und eingereicht von ${login}.\n\nDer PR legt nur \`${file}\` an. Die Seiten der Spezifikation ändern sich erst mit dem Capture dieser Quelle.`,
        });
        conversation.setPullRequest(created);
        return created;
      } finally {
        await workspace.discard(root).catch(() => {});
      }
    } finally {
      entry.submitting = false;
    }
  }

  #refining(family: number): boolean {
    return [...this.#entries.values()].some((entry) => entry.family === family && entry.conversation.active);
  }

  #notSubmitting(entry: Entry): void {
    if (entry.submitting) throw new ConversationError('Die Notiz wird gerade eingereicht.');
  }

  #entry(id: string): Entry {
    const entry = this.#entries.get(id);
    if (!entry) throw new ConversationError('Dieses Gespräch gibt es nicht.');
    return entry;
  }
}
