import type { IssueType, PullRequestRef } from './model.ts';

export interface Question {
  question: string;
  /** Antwort, die die KI empfiehlt. */
  recommendation: string;
}

export interface TicketChange {
  number: number;
  url: string;
  type: IssueType;
  kind: 'erstellt' | 'geändert';
  before: { title: string; body: string } | null;
  after: { title: string; body: string };
  reason: string;
}

/** Was die KI wollte oder behauptete und das Dashboard nicht übernommen hat. */
export interface Rejection {
  target: string;
  reason: string;
}

export interface Answer {
  text: string;
  questions: Question[];
  /** IDs von systems42-Seiten. */
  sources: string[];
  changes: TicketChange[];
  rejected: Rejection[];
}

export interface ConversationMessage extends Answer {
  at: string;
  from: 'person' | 'ki';
  author: string;
}

export type ConversationTopic =
  | { kind: 'refinement'; ticket: number; title: string }
  | { kind: 'diskussion'; page: { id: string; title: string } | null };

export interface Note {
  title: string;
  markdown: string;
}

export interface ConversationState {
  id: string;
  topic: ConversationTopic;
  startedBy: string;
  startedAt: string;
  /** Stand des Repositories, den die KI liest. */
  commit: string;
  status: 'antwortet' | 'bereit' | 'beendet';
  messages: ConversationMessage[];
  error: string | null;
  /** Entwurf oder eingereichte Fassung des Ergebnisses. */
  note: Note | null;
  pullRequest: PullRequestRef | null;
}

/** Regelverstoß im Gespräch. Die Meldung geht an die Person. */
export class ConversationError extends Error {}

export interface ConversationOptions {
  id: string;
  topic: ConversationTopic;
  startedBy: string;
  commit: string;
  agent: string;
  respond(messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer>;
  onChange(state: ConversationState): void;
}

/** Wechselrede zwischen Person und KI. Lebt nur im Speicher; was bleiben soll, steht in Tickets oder einer Notiz. */
export class Conversation {
  readonly #options: ConversationOptions;
  readonly #state: ConversationState;
  #abort: AbortController | null = null;

  constructor(options: ConversationOptions) {
    this.#options = options;
    const { id, topic, startedBy, commit } = options;
    this.#state = { id, topic, startedBy, commit, startedAt: new Date().toISOString(), status: 'bereit', messages: [], error: null, note: null, pullRequest: null };
  }

  get state(): ConversationState {
    return structuredClone(this.#state);
  }

  get active(): boolean {
    return this.#state.status !== 'beendet';
  }

  say(text: string, author: string): Promise<void> {
    this.#idle();
    this.#state.messages.push({ at: new Date().toISOString(), from: 'person', author, text, questions: [], sources: [], changes: [], rejected: [] });
    return this.#answer();
  }

  /** Wiederholt die Antwort nach einem Fehler oder Abbruch. */
  retry(): Promise<void> {
    this.#idle();
    if (this.#state.messages.at(-1)?.from !== 'person') throw new ConversationError('Es gibt keine unbeantwortete Nachricht.');
    return this.#answer();
  }

  #answer(): Promise<void> {
    return this.work(async (signal) => {
      const answer = await this.#options.respond(this.#state.messages, signal);
      // Auch nach einem Abbruch zeigen: Änderungen an Tickets können schon geschrieben sein.
      this.#state.messages.push({ at: new Date().toISOString(), from: 'ki', author: this.#options.agent, ...answer });
    });
  }

  /** Führt eine Arbeit der KI aus. Fehler landen im Gespräch, nicht beim Aufrufer. */
  async work(action: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.#idle();
    const abort = new AbortController();
    this.#abort = abort;
    this.#state.status = 'antwortet';
    this.#state.error = null;
    this.#changed();
    try {
      await action(abort.signal);
    } catch (error) {
      if (this.active) this.#state.error = abort.signal.aborted ? 'Die Antwort wurde abgebrochen.' : error instanceof Error ? error.message : String(error);
    }
    this.#abort = null;
    if (this.active) this.#state.status = 'bereit';
    this.#changed();
  }

  setNote(note: Note): void {
    this.#state.note = note;
    this.#changed();
  }

  setPullRequest(pullRequest: PullRequestRef): void {
    this.#state.pullRequest = pullRequest;
    this.#changed();
  }

  stop(): void {
    this.#abort?.abort();
  }

  end(): void {
    if (!this.active) return;
    this.#state.status = 'beendet';
    this.stop();
    this.#changed();
  }

  #idle(): void {
    if (this.#state.status === 'beendet') throw new ConversationError('Das Gespräch ist beendet.');
    if (this.#state.status === 'antwortet') throw new ConversationError('Die KI antwortet noch.');
  }

  #changed(): void {
    this.#options.onChange(this.state);
  }
}
