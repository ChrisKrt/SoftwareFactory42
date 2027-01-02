import { EventType, type AGUIEvent } from '@ag-ui/core';
import type { AgentEvent, AgentStep, ConversationState, Surface } from '@factory/workflow';

/** Größtes Formular, das die KI zeigen darf. Die Oberfläche prüft es noch gegen den Katalog. */
const MAX_SURFACE = 20_000;
const FENCE = /```a2ui[^\n]*\n([\s\S]*?)```/g;

/** Trennt Bedienelemente der KI vom Text. Ungültige Blöcke fallen weg und werden gemeldet. */
export function splitSurfaces(text: string): { text: string; surfaces: Surface[]; problems: string[] } {
  const surfaces: Surface[] = [];
  const problems: string[] = [];
  const rest = text.replace(FENCE, (_all, source: string) => {
    try {
      if (source.length > MAX_SURFACE) throw new Error('Es ist zu groß.');
      const { createSurface } = JSON.parse(source) as { createSurface?: Record<string, unknown> };
      if (typeof createSurface !== 'object' || createSurface === null || !Array.isArray(createSurface.components)) throw new Error('createSurface mit components fehlt.');
      surfaces.push({ version: '1.0', createSurface: { ...createSurface, surfaceId: `formular-${surfaces.length + 1}`, catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' } });
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
    return '';
  });
  return { text: rest.trim(), surfaces, problems };
}

/** Der lesbare Teil einer Nachricht, die noch entsteht: bei JSON nur `reply`, sonst alles ohne Bedienelemente. */
export function visibleText(raw: string): string {
  const readable = (text: string) => text.replace(/```a2ui[\s\S]*?(?:\n```|$)/g, '').replace(/`{1,3}(?:a(?:2(?:u(?:i)?)?)?)?$/, '');
  const json = /^\s*(?:```json\s*)?\{/.test(raw);
  if (!json) return readable(raw);
  const body = /"reply"\s*:\s*"((?:[^"\\]|\\(?:u[0-9a-fA-F]{4}|[^u]))*)/.exec(raw)?.[1] ?? '';
  try {
    return readable((JSON.parse(`"${body}"`) as string).replace(/[\ud800-\udbff]$/, ''));
  } catch {
    // Zum Beispiel ein roher Zeilenumbruch. Die fertige Antwort prüft ohnehin das Schema.
    return '';
  }
}

/** Worauf sich ein Werkzeugaufruf bezieht. Beide SDKs nennen Pfad und Suchmuster unterschiedlich. */
const targetOf = (input: Record<string, unknown>) => (typeof input.number === 'number' ? `#${input.number}` : ['query', 'path', 'file_path', 'pattern', 'glob'].flatMap((key) => (typeof input[key] === 'string' ? [input[key]] : [])).join(' '));

/**
 * Eine Antwort der KI als Folge von AG-UI-Ereignissen. Sie hält alle Ereignisse, damit auch ein später
 * verbundenes Fenster die Antwort von Anfang an sieht. Sie endet unabhängig davon, wer zuschaut.
 */
export class LiveRun {
  readonly threadId: string;
  readonly runId: string;
  readonly steps: AgentStep[] = [];
  /** Modell der letzten Nachricht, falls die Runtime es nennt. */
  model: string | null = null;
  readonly #events: AGUIEvent[] = [];
  readonly #listeners = new Set<(event: AGUIEvent | null) => void>();
  readonly #open = new Map<string, AgentStep>();
  #message: { id: string; raw: string; sent: string; started: boolean } | null = null;
  #messages = 0;
  #done = false;

  constructor(threadId: string, runId: string) {
    this.threadId = threadId;
    this.runId = runId;
    this.#emit({ type: EventType.RUN_STARTED, threadId, runId, timestamp: Date.now() });
  }

  get done(): boolean {
    return this.#done;
  }

  /** `null` beendet den Strom. */
  subscribe(listener: (event: AGUIEvent | null) => void): () => void {
    this.#events.forEach(listener);
    if (this.#done) listener(null);
    else this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  on(event: AgentEvent): void {
    if (this.#done) return;
    if (event.type === 'message') {
      this.#closeMessage();
      this.#message = { id: `${this.runId}-${++this.#messages}`, raw: '', sent: '', started: false };
    } else if (event.type === 'text') {
      this.#message ??= { id: `${this.runId}-${++this.#messages}`, raw: '', sent: '', started: false };
      this.#message.raw += event.delta;
      this.#flush(visibleText(this.#message.raw));
    } else if (event.type === 'tool') {
      this.#closeMessage();
      const step = { tool: event.name, target: targetOf(event.input), ok: true };
      this.steps.push(step);
      this.#open.set(event.id, step);
      this.#emit({ type: EventType.TOOL_CALL_START, toolCallId: event.id, toolCallName: event.name });
      this.#emit({ type: EventType.TOOL_CALL_ARGS, toolCallId: event.id, delta: JSON.stringify(event.input) });
      this.#emit({ type: EventType.TOOL_CALL_END, toolCallId: event.id });
    } else if (event.type === 'model') {
      this.model = event.model;
    } else {
      const step = this.#open.get(event.id);
      if (!step) return;
      step.ok = event.ok;
      this.#open.delete(event.id);
      this.#emit({ type: EventType.TOOL_CALL_RESULT, messageId: `${event.id}-ergebnis`, toolCallId: event.id, role: 'tool', content: event.ok ? 'fertig' : 'abgelehnt oder fehlgeschlagen' });
    }
  }

  finish(state: ConversationState): void {
    if (this.#done) return;
    this.#closeMessage();
    for (const id of this.#open.keys()) this.on({ type: 'tool-end', id, ok: false });
    const last = state.messages.at(-1);
    if (last?.from === 'ki') {
      last.surfaces.forEach((surface, index) => this.#emit({ type: EventType.ACTIVITY_SNAPSHOT, messageId: `${this.runId}-formular-${index + 1}`, activityType: 'a2ui-surface', content: { a2ui_operations: [surface] } }));
    }
    this.#emit({ type: EventType.STATE_SNAPSHOT, snapshot: state });
    if (state.error) this.#emit({ type: EventType.RUN_ERROR, message: state.error });
    else this.#emit({ type: EventType.RUN_FINISHED, threadId: this.threadId, runId: this.runId, outcome: { type: 'success' } });
    this.#done = true;
    this.#listeners.forEach((listener) => listener(null));
    this.#listeners.clear();
  }

  #flush(text: string): void {
    const message = this.#message!;
    // Entpuppt sich Text nachträglich als Bedienelement, bleibt stehen, was schon gesendet ist.
    if (text.length <= message.sent.length || !text.startsWith(message.sent)) return;
    if (!message.started) this.#emit({ type: EventType.TEXT_MESSAGE_START, messageId: message.id, role: 'assistant' });
    message.started = true;
    this.#emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: message.id, delta: text.slice(message.sent.length) });
    message.sent = text;
  }

  #closeMessage(): void {
    if (this.#message?.started) this.#emit({ type: EventType.TEXT_MESSAGE_END, messageId: this.#message.id });
    this.#message = null;
  }

  #emit(event: AGUIEvent): void {
    this.#events.push(event);
    this.#listeners.forEach((listener) => listener(event));
  }
}
