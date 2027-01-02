import { createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import { agentsFor, viewKey } from '@factory/workflow/agents';
import type { AGUIEvent } from '@ag-ui/core';
import type { AgentId, ConversationState, View } from '@factory/workflow';
import type { ContextInput } from '../../server/conversations.ts';
import { agui, useShared } from './api.ts';
import { samePlace } from './ui.tsx';
import { open, useWorkbench } from './workbench.tsx';

/** Was von der laufenden Antwort schon da ist, in der Reihenfolge des Eintreffens. */
export type LivePart = { kind: 'text'; id: string; text: string } | { kind: 'step'; id: string; tool: string; target: string; state: 'läuft' | 'fertig' | 'fehler' };

function reduce(parts: LivePart[], event: AGUIEvent): LivePart[] {
  const change = (id: string, update: (part: LivePart) => LivePart) => parts.map((part) => (part.id === id ? update(part) : part));
  switch (event.type) {
    case 'RUN_STARTED': return [];
    case 'TEXT_MESSAGE_START': return [...parts, { kind: 'text', id: event.messageId, text: '' }];
    case 'TEXT_MESSAGE_CONTENT': return change(event.messageId, (part) => (part.kind === 'text' ? { ...part, text: part.text + event.delta } : part));
    case 'TOOL_CALL_START': return [...parts, { kind: 'step', id: event.toolCallId, tool: event.toolCallName, target: '', state: 'läuft' }];
    case 'TOOL_CALL_ARGS': {
      const input = JSON.parse(event.delta) as Record<string, unknown>;
      const target = typeof input.number === 'number' ? `#${input.number}` : ['query', 'path', 'file_path', 'pattern', 'glob'].flatMap((key) => (typeof input[key] === 'string' ? [input[key]] : [])).join(' ');
      return change(event.toolCallId, (part) => (part.kind === 'step' ? { ...part, target } : part));
    }
    case 'TOOL_CALL_RESULT': return change(event.toolCallId, (part) => (part.kind === 'step' ? { ...part, state: event.content === 'fertig' ? 'fertig' : 'fehler' } : part));
    default: return parts;
  }
}

interface Chat {
  /** Gespräch der offenen Ansicht. */
  conversation: ConversationState | null;
  live: LivePart[];
  /** Beginn der laufenden Antwort in Millisekunden. */
  since: number | null;
  text: string;
  setText(text: string): void;
  /** Agenten der Ansicht, der voreingestellte zuerst. */
  agents: AgentId[];
  agent: AgentId;
  setAgent(agent: AgentId): void;
  /** Angeheftet, zusätzlich zu dem, was im Editor offen ist. */
  pinned: ContextInput[];
  togglePin(ref: ContextInput): void;
  followEditor: boolean;
  setFollowEditor(follow: boolean): void;
  context: ContextInput[];
  sending: boolean;
  /** Gerade lässt sich nichts absenden: Der Agent antwortet oder ist nicht verfügbar. */
  blocked: boolean;
  error: string | null;
  send(text?: string): Promise<void>;
  /** Öffnet den Chat und gibt dem voreingestellten Agenten einen Auftrag. Eine angefangene Eingabe bleibt stehen. */
  ask(text: string): void;
  /** Zeigt ein Gespräch in seiner Ansicht. null: ein neues zur offenen Ansicht. */
  show(conversation: ConversationState | null): void;
}

const Context = createContext<Chat | null>(null);
export const useChat = () => use(Context)!;

/** Wert je Ansicht, der ein Neuladen übersteht. Er bleibt in diesem Browser. */
function useStored(key: string): [Record<string, string>, (view: string, value: string | null | ((current: string) => string | null)) => void] {
  const [values, setValues] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, string>; } catch { return {}; }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(values)), [key, values]);
  const set = useCallback((view: string, value: string | null | ((current: string) => string | null)) => setValues(({ [view]: current = '', ...rest }) => {
    const next = typeof value === 'function' ? value(current) : value;
    return next ? { ...rest, [view]: next } : rest;
  }), []);
  return [values, set];
}

const NEW = 'neu';
const placeOfView = (view: View) => (view.kind === 'ticket' ? `tickets/${view.number}` : view.kind === 'pull-request' ? `pull-requests/${view.number}` : view.kind === 'seite' ? `spezifikation/${view.id}` : view.kind === 'inbox' ? 'inbox' : 'backlog');

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { conversations, overview } = useShared();
  const { focus, chatView: view, setLayout } = useWorkbench();
  const key = viewKey(view);
  const [active, setActive] = useStored('factory.chats');
  const [texts, setTexts] = useStored('factory.eingaben');
  const [lives, setLives] = useState<Record<string, LivePart[]>>({});
  const [starts, setStarts] = useState<Record<string, number>>({});
  const [chosen, setChosen] = useState<Record<string, AgentId>>({});
  const [pins, setPins] = useState<Record<string, ContextInput[]>>({});
  const [followEditor, setFollowEditor] = useState(true);
  const [sendings, setSendings] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const reading = useRef(new Set<string>());
  const own = conversations?.filter((entry) => viewKey(entry.view) === key) ?? [];
  const conversation = active[key] === NEW ? null : own.find((entry) => entry.id === active[key]) ?? own[0] ?? null;
  const pinned = pins[key] ?? [];
  // Das Ticket der Ansicht kennt der Agent immer.
  const shown = focus && (followEditor || focus.kind === 'ticket') ? focus : null;
  const context = [...(shown ? [shown] : []), ...pinned.filter((ref) => !(shown && samePlace(ref, shown)))];
  const text = texts[key] ?? '';
  const sending = sendings[key] ?? false;
  const agents = agentsFor(view, view.kind === 'ticket' ? overview?.tickets.find((entry) => entry.number === view.number) : undefined, focus?.kind === 'ticket' ? focus.marked?.section : null);
  const wanted = chosen[key];
  const agent = wanted && agents.includes(wanted) ? wanted : agents[0]!;

  /** Jeder Strom wird nur einmal gelesen. */
  const follow = useCallback(async (id: string, read: (onEvent: (event: AGUIEvent) => void) => Promise<void>, onStart?: () => void) => {
    reading.current.add(id);
    try {
      await read((event) => {
        if (event.type === 'RUN_STARTED') {
          onStart?.();
          setStarts((all) => ({ ...all, [id]: event.timestamp ?? Date.now() }));
        }
        setLives((all) => ({ ...all, [id]: reduce(all[id] ?? [], event) }));
      });
    } finally {
      reading.current.delete(id);
    }
  }, []);

  // Nach dem Neuladen oder in einem zweiten Fenster: an die laufende Antwort anschließen.
  const answering = conversation?.status === 'antwortet' ? conversation.id : null;
  useEffect(() => {
    if (answering && !sending && !reading.current.has(answering)) void follow(answering, (onEvent) => agui.attach(answering, onEvent)).catch(() => {});
  }, [answering, sending, follow]);

  const deliver = async (value: string, by: AgentId | null) => {
    if (!value.trim() || sending) return;
    const id = conversation?.id ?? crypto.randomUUID();
    const failed = (error: string | null) => setErrors((all) => ({ ...all, [key]: error }));
    const busy = (state: boolean) => setSendings((all) => ({ ...all, [key]: state }));
    busy(true);
    failed(null);
    try {
      await follow(id, (onEvent) => agui.send({ threadId: id, text: value, context, view, agent: by }, onEvent), () => {
        setActive(key, id);
        busy(false);
        setTexts(key, (current) => (current === value ? null : current));
      });
    } catch (cause) {
      failed((cause as Error).message);
    } finally {
      busy(false);
    }
  };
  return (
    <Context value={{
      conversation, live: (conversation && lives[conversation.id]) ?? [], since: (conversation && starts[conversation.id]) ?? null, text, agents, agent, pinned, followEditor, setFollowEditor, context, sending,
      blocked: answering !== null || sending || !overview || overview.chat.name === null,
      error: errors[key] ?? null,
      setText: (value) => setTexts(key, value),
      setAgent: (next) => setChosen((all) => ({ ...all, [key]: next })),
      togglePin: (ref) => setPins((all) => ({ ...all, [key]: pinned.some((entry) => samePlace(entry, ref)) ? pinned.filter((entry) => !samePlace(entry, ref)) : [...pinned, ref] })),
      send: (value = text) => deliver(value, wanted === agent ? agent : null),
      ask: (value) => { setLayout({ chatOpen: true }); void deliver(value, null); },
      show: (next) => {
        setErrors((all) => ({ ...all, [key]: null }));
        setActive(next ? viewKey(next.view) : key, next?.id ?? NEW);
        setLayout({ chatOpen: true });
        if (next && viewKey(next.view) !== key) open(placeOfView(next.view));
      },
    }}>{children}</Context>
  );
}
