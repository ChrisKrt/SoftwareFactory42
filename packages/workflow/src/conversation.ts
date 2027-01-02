import type { AgentId, View } from './agents.ts';
import type { DiffLines } from './patch.ts';
import type { Content, Proposal } from './proposals.ts';

export interface Question {
  question: string;
  /** Antwort, die die KI empfiehlt. */
  recommendation: string;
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
  /** Auf Wunsch mit einer Markierung: dem Abschnitt, in dem sie beginnt, und ihrem Wortlaut. */
  | { kind: 'ticket'; number: number; title: string; marked?: { section: string | null; text: string } | null };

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
  proposals: Proposal[];
  rejected: Rejection[];
  surfaces: Surface[];
  steps: AgentStep[];
  /** Was der Agent nicht berücksichtigen konnte. */
  notices: string[];
  /** Modell, das geantwortet hat. Bei einer automatischen Auswahl ein anderes als das gewählte. */
  model?: string | null;
}

export interface ConversationMessage extends Answer {
  at: string;
  from: 'person' | 'ki';
  author: string;
  /** Agent, der geantwortet hat oder antworten soll. In Gesprächen aus älteren Fassungen fehlt er. */
  agent: AgentId | null;
  /** Nur bei Nachrichten der Person. */
  context: ContextRef[];
}

export interface ConversationState {
  id: string;
  /** Ansicht, zu der das Gespräch gehört. */
  view: View;
  title: string;
  startedBy: string;
  startedAt: string;
  /** Stand des Repositories, den die KI liest. */
  commit: string;
  status: 'antwortet' | 'bereit';
  messages: ConversationMessage[];
  error: string | null;
}

/** Regelverstoß im Gespräch. Die Meldung geht an die Person. */
export class ConversationError extends Error {}

export interface ConversationOptions {
  id: string;
  view: View;
  title: string;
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
    const { id, view, title, startedBy, commit, restored } = options;
    if (restored) {
      this.#state = structuredClone(restored);
      if (restored.status === 'antwortet') Object.assign(this.#state, { status: 'bereit', error: 'Das Dashboard wurde beendet, während die KI gearbeitet hat.' });
      return;
    }
    this.#state = { id, view, title, startedBy, commit, startedAt: new Date().toISOString(), status: 'bereit', messages: [], error: null };
  }

  get state(): ConversationState {
    return structuredClone(this.#state);
  }

  /** Die KI liest ab der nächsten Antwort einen neueren Stand. */
  setCommit(commit: string): void {
    this.#state.commit = commit;
  }

  say(text: string, author: string, agent: AgentId, context: ContextRef[] = []): Promise<void> {
    this.#idle();
    this.#state.messages.push({ at: new Date().toISOString(), from: 'person', author, agent, text, context, questions: [], sources: [], proposals: [], rejected: [], surfaces: [], steps: [], notices: [] });
    return this.#answer();
  }

  /** Wiederholt die Antwort nach einem Fehler oder Abbruch. */
  retry(): Promise<void> {
    this.#idle();
    if (this.#state.messages.at(-1)?.from !== 'person') throw new ConversationError('Es gibt keine unbeantwortete Nachricht.');
    return this.#answer();
  }

  #answer(): Promise<void> {
    return this.#work(async (signal) => {
      const author = this.#options.agent();
      const { agent } = this.#state.messages.at(-1)!;
      const answer = await this.#options.respond(this.#state.messages, signal);
      this.#state.messages.push({ at: new Date().toISOString(), from: 'ki', author, agent, context: [], ...answer });
    });
  }

  /** Fehler landen im Gespräch, nicht beim Aufrufer. */
  async #work(action: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.#idle();
    const abort = new AbortController();
    this.#abort = abort;
    this.#state.status = 'antwortet';
    this.#state.error = null;
    this.#changed();
    try {
      await action(abort.signal);
    } catch (error) {
      this.#state.error = abort.signal.aborted ? 'Die Antwort wurde abgebrochen.' : error instanceof Error ? error.message : String(error);
    }
    this.#abort = null;
    this.#state.status = 'bereit';
    this.#changed();
  }

  /** Hält fest, was aus einem Vorschlag wurde. */
  settle(proposal: string, change: Partial<Pick<Proposal, 'state' | 'problem' | 'result'>>): void {
    Object.assign(this.#proposal(proposal), change);
    this.#changed();
  }

  /** Die Fassung der Person eines Ticketentwurfs. */
  edit(proposal: string, content: Content): void {
    const found = this.#proposal(proposal);
    if (found.kind !== 'entwurf') throw new ConversationError('Nur ein Ticketentwurf lässt sich hier ändern.');
    found.after = content;
    this.#changed();
  }

  #proposal(id: string): Proposal {
    const found = this.#state.messages.flatMap((entry) => entry.proposals).find((entry) => entry.id === id);
    if (!found) throw new ConversationError('Diesen Vorschlag gibt es nicht.');
    return found;
  }

  stop(): void {
    this.#abort?.abort();
  }

  #idle(): void {
    if (this.#state.status === 'antwortet') throw new ConversationError('Die KI antwortet noch.');
  }

  #changed(): void {
    this.#options.onChange(this.state);
  }
}
