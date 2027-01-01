import type { IssueType, TicketRef } from './model.ts';
import type { DiffLines } from './patch.ts';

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

/** Worauf sich eine Nachricht bezieht: Seite der Spezifikation oder Pull Request, auf Wunsch mit markierten Zeilen, oder Ticket. */
export type ContextRef =
  | { kind: 'seite'; id: string; title: string; lines: { from: number; to: number } | null }
  /** `head` ist der Commit, den die Person gerade sieht. Ohne ihn gilt der neueste Stand. */
  | { kind: 'pull-request'; number: number; title: string; lines: DiffLines | null; head?: string }
  | { kind: 'ticket'; number: number; title: string };

/** Werkzeugaufruf der KI. */
export interface AgentStep {
  tool: string;
  target: string;
  ok: boolean;
}

/** Bedienelemente der KI: eine A2UI-Nachricht `createSurface`, Version 1.0. */
export type Surface = Record<string, unknown>;

export interface Answer {
  text: string;
  questions: Question[];
  /** IDs von Seiten der Spezifikation. */
  sources: string[];
  changes: TicketChange[];
  rejected: Rejection[];
  surfaces: Surface[];
  steps: AgentStep[];
  /** Modell, das geantwortet hat. Bei einer automatischen Auswahl ein anderes als das gewählte. */
  model?: string | null;
}

export interface ConversationMessage extends Answer {
  at: string;
  from: 'person' | 'ki';
  author: string;
  /** Nur bei Nachrichten der Person. */
  context: ContextRef[];
}

export type ConversationTopic =
  | { kind: 'refinement'; ticket: number; title: string }
  | { kind: 'diskussion'; title: string };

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
  /** Entwurf oder abgelegte Fassung des Ergebnisses. */
  note: Note | null;
  /** Ticket in der Inbox, das aus der Notiz entstanden ist. */
  ticket: TicketRef | null;
}

/** Regelverstoß im Gespräch. Die Meldung geht an die Person. */
export class ConversationError extends Error {}

export interface ConversationOptions {
  id: string;
  topic: ConversationTopic;
  startedBy: string;
  commit: string;
  /** Name der KI, die als Nächstes antwortet. */
  agent(): string;
  respond(messages: readonly ConversationMessage[], signal: AbortSignal): Promise<Answer>;
  onChange(state: ConversationState): void;
  /** Gespeicherter Stand aus einem früheren Lauf des Dashboards. */
  restored?: ConversationState;
}

/** Wechselrede zwischen Person und KI. Speichern übernimmt, wer `onChange` hört. */
export class Conversation {
  readonly #options: ConversationOptions;
  readonly #state: ConversationState;
  #abort: AbortController | null = null;

  constructor(options: ConversationOptions) {
    this.#options = options;
    const { id, topic, startedBy, commit, restored } = options;
    if (restored) {
      // Älteren Ständen fehlt `ticket`.
      this.#state = { ...structuredClone(restored), ticket: restored.ticket ?? null };
      if (restored.status === 'antwortet') Object.assign(this.#state, { status: 'bereit', error: 'Das Dashboard wurde beendet, während die KI gearbeitet hat.' });
      return;
    }
    this.#state = { id, topic, startedBy, commit, startedAt: new Date().toISOString(), status: 'bereit', messages: [], error: null, note: null, ticket: null };
  }

  get state(): ConversationState {
    return structuredClone(this.#state);
  }

  get active(): boolean {
    return this.#state.status !== 'beendet';
  }

  /** Die KI liest ab der nächsten Antwort einen neueren Stand. */
  setCommit(commit: string): void {
    this.#state.commit = commit;
  }

  say(text: string, author: string, context: ContextRef[] = []): Promise<void> {
    this.#idle();
    this.#state.messages.push({ at: new Date().toISOString(), from: 'person', author, text, context, questions: [], sources: [], changes: [], rejected: [], surfaces: [], steps: [] });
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
      const author = this.#options.agent();
      const answer = await this.#options.respond(this.#state.messages, signal);
      // Auch nach einem Abbruch zeigen: Änderungen an Tickets können schon geschrieben sein.
      this.#state.messages.push({ at: new Date().toISOString(), from: 'ki', author, context: [], ...answer });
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

  setTicket(ticket: TicketRef): void {
    this.#state.ticket = ticket;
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
