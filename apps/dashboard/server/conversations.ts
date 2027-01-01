import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  commitMessage, commitSubject,
  Conversation, ConversationError, checkChange, discussionPrompt, discussionSchema, familyOf, jsonSchema, notePrompt, noteSchema, refinementProblem, refinementPrompt, refinementSchema, refinementScope,
} from '@factory/workflow';
import type { AgentPhase, AgentRuntime, Answer, ConversationMessage, ConversationState, ConversationTopic, Note, ProposedChange, PullRequestRef, Rejection, Ticket, TicketChange } from '@factory/workflow';
import type { z } from 'zod';
import type { Backlog } from './backlog.ts';
import type { FactoryConfig } from './config.ts';
import type { Factory } from './factory.ts';
import { GitWorkspace, checkoutState, git, slug } from './git.ts';
import type { Submitter } from './github.ts';
import type { Specification } from './spec.ts';

export interface ConversationsOptions {
  root: string;
  worktrees: string;
  config: FactoryConfig;
  backlog: Backlog;
  runtime: AgentRuntime | string;
  submitter: Submitter;
  factory: Factory;
  specification: Specification;
}

interface Entry {
  conversation: Conversation;
  /** Sauberer Stand aus Git. Im Checkout der Person könnten Zugangsdaten oder Entwürfe liegen. */
  folder: string;
  /** Feature, für das während des Refinements kein Run starten darf. */
  family: number | null;
  submitting: boolean;
  work: Promise<void>;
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
  #closed = false;

  constructor(options: ConversationsOptions) {
    this.#options = options;
    options.factory.guardStart((feature) => (this.#refining(feature) ? `Zu #${feature} läuft ein Refinement. Beende es, bevor du das Feature startest.` : null));
  }

  list(): ConversationState[] {
    return [...this.#entries.values()].map(({ conversation }) => conversation.state).reverse();
  }

  subscribe(listener: (state: ConversationState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async startRefinement(number: number, text: string): Promise<ConversationState> {
    const { backlog, factory } = this.#options;
    const ticket = (await backlog.list()).find((entry) => entry.number === number);
    if (!ticket) throw new ConversationError(`Ticket #${number} gibt es nicht.`);
    const problem = refinementProblem(ticket);
    if (problem) throw new ConversationError(problem);
    const family = familyOf(ticket);
    return this.#start({ kind: 'refinement', ticket: number, title: ticket.title }, text, family, () => {
      if (factory.isBusy(family)) throw new ConversationError(`Zu Feature #${family} läuft ein Run. Refinement ist danach wieder möglich.`);
      if (this.#refining(family)) throw new ConversationError('Zu diesem Feature läuft schon ein Refinement. Beende es zuerst.');
    });
  }

  async startDiscussion(pageId: string | null, text: string): Promise<ConversationState> {
    const page = pageId === null ? null : await this.#options.specification.page(pageId);
    if (pageId !== null && !page) throw new ConversationError(`Die Seite ${pageId} gibt es nicht.`);
    return this.#start({ kind: 'diskussion', page: page && { id: page.id, title: page.title } }, text, null, () => {});
  }

  async #start(topic: ConversationTopic, text: string, family: number | null, check: () => void): Promise<ConversationState> {
    const { backlog, root, worktrees, runtime } = this.#options;
    if (typeof runtime === 'string') throw new ConversationError(`Es ist keine Agentenruntime verfügbar: ${runtime}`);
    const [login, commit] = await Promise.all([backlog.login(), git(root, ['rev-parse', 'HEAD'])]);
    const id = randomUUID();
    const folder = join(worktrees, basename(root), `gespraech-${id.slice(0, 8)}`);
    // Zwischen Prüfung und Eintrag darf nichts warten, sonst könnten Refinement und Run zugleich beginnen.
    if (this.#closed) throw new ConversationError('Das Dashboard wird beendet.');
    check();
    const entry: Entry = {
      folder, family, submitting: false, work: Promise.resolve(),
      conversation: new Conversation({
        id, topic, startedBy: login, commit, agent: runtime.name,
        respond: (messages, signal) => (topic.kind === 'refinement' ? this.#refine(entry, runtime, topic.ticket, messages, signal) : this.#discuss(entry, runtime, topic.page?.id ?? null, messages, signal)),
        onChange: (state) => this.#listeners.forEach((listener) => listener(state)),
      }),
    };
    this.#entries.set(id, entry);
    try {
      await mkdir(join(folder, '..'), { recursive: true });
      await git(root, ['worktree', 'add', '--quiet', '--detach', folder, commit]);
    } catch (error) {
      this.#entries.delete(id);
      throw error;
    }
    entry.work = entry.conversation.say(text, login);
    return entry.conversation.state;
  }

  async say(id: string, text: string): Promise<void> {
    const entry = this.#entry(id);
    const login = await this.#options.backlog.login();
    this.#notSubmitting(entry);
    this.#run(entry, () => entry.conversation.say(text, login));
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
    await this.#end(entry);
  }

  async #end(entry: Entry): Promise<void> {
    if (!entry.conversation.active) return;
    entry.conversation.end();
    await entry.work;
    // Unter Windows hält der beendete Agent den Ordner noch kurz fest, daher mit Wiederholung statt „git worktree remove“.
    await rm(entry.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    await git(this.#options.root, ['worktree', 'prune']).catch(() => {});
  }

  /** Beendet alle Gespräche und entfernt ihre Arbeitskopien. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const entry of this.#entries.values()) await this.#end(entry);
  }

  /** Regelverstöße gehen sofort an den Aufrufer, die Antwort der KI kommt später über `subscribe`. */
  #run(entry: Entry, action: () => Promise<void>): void {
    const { status } = entry.conversation.state;
    if (status !== 'bereit') throw new ConversationError(status === 'beendet' ? 'Das Gespräch ist beendet.' : 'Die KI antwortet noch.');
    entry.work = action();
  }

  async #ask<T extends z.ZodType>(entry: Entry, runtime: AgentRuntime, phase: AgentPhase, prompt: string, schema: T, signal: AbortSignal): Promise<z.infer<T>> {
    const result = await runtime.run({
      phase,
      role: phase === 'refinement' ? 'Refinement-Agent' : 'Diskussion der Spezifikation',
      worktree: entry.folder,
      prompt,
      outputSchema: jsonSchema(schema),
      signal,
      confirmShell: async () => false,
    });
    signal.throwIfAborted();
    const parsed = schema.safeParse(result);
    if (!parsed.success) throw new Error(`Die Antwort der KI ist unvollständig: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
    return parsed.data;
  }

  // Refinement

  async #refine(entry: Entry, runtime: AgentRuntime, number: number, messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer> {
    const tickets = await this.#options.backlog.list();
    const topic = tickets.find((ticket) => ticket.number === number);
    if (!topic) throw new Error(`#${number} gibt es nicht mehr.`);
    const problem = refinementProblem(topic);
    if (problem) throw new Error(problem);
    const answer = await this.#ask(entry, runtime, 'refinement', refinementPrompt(topic, tickets, messages, this.#options.factory.language), refinementSchema, signal);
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
    return { text: answer.reply, questions: answer.questions, sources: [], changes, rejected };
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

  async #discuss(entry: Entry, runtime: AgentRuntime, page: string | null, messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer> {
    const { specification } = this.#options;
    const answer = await this.#ask(entry, runtime, 'diskussion', discussionPrompt(await this.#page(page), messages, this.#options.factory.language), discussionSchema, signal);
    const known = new Set((await specification.search('')).map((hit) => hit.id));
    const sources = [...new Set(answer.sources.map((source) => /[A-Z]+-\d+/.exec(source)?.[0] ?? source))];
    return {
      text: answer.reply, questions: [], changes: [],
      sources: sources.filter((source) => known.has(source)),
      rejected: sources.filter((source) => !known.has(source)).map((source) => ({ target: `Quelle ${source}`, reason: 'Diese Seite gibt es nicht. Prüfe die Aussage selbst.' })),
    };
  }

  async #page(id: string | null) {
    return id === null ? null : this.#options.specification.page(id);
  }

  /** Lässt die KI das Ergebnis der Diskussion als Notiz entwerfen. Eingereicht wird sie erst durch die Person. */
  draftNote(id: string): void {
    const entry = this.#entry(id);
    const { runtime } = this.#options;
    const { topic, messages, pullRequest } = entry.conversation.state;
    if (topic.kind !== 'diskussion' || typeof runtime === 'string') throw new ConversationError('Nur Diskussionen der Spezifikation ergeben eine Notiz.');
    if (pullRequest) throw new ConversationError('Die Notiz ist schon eingereicht.');
    if (messages.at(-1)?.from !== 'ki') throw new ConversationError('Warte zuerst auf eine Antwort der KI.');
    this.#notSubmitting(entry);
    this.#run(entry, () => entry.conversation.work(async (signal) => {
      entry.conversation.setNote(await this.#ask(entry, runtime, 'diskussion', notePrompt(await this.#page(topic.page?.id ?? null), messages), noteSchema, signal));
    }));
  }

  /** Reicht die von der Person geprüfte Notiz als PR ein. Auf main landet sie erst mit dem Merge. */
  async submitNote(id: string, note: Note): Promise<PullRequestRef> {
    const entry = this.#entry(id);
    const { conversation } = entry;
    this.#notSubmitting(entry);
    const { status, note: draft, pullRequest, topic } = conversation.state;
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
        const about = topic.kind === 'diskussion' && topic.page ? ` zu ${topic.page.id} ${topic.page.title}` : '';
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
    if (!entry) throw new ConversationError('Dieses Gespräch gibt es nicht. Nach einem Neustart des Dashboards sind Gespräche nicht mehr verfügbar.');
    return entry;
  }
}
