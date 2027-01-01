import { createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import type { AGUIEvent } from '@ag-ui/core';
import type { ConversationState } from '@factory/workflow';
import type { ContextInput } from '../../server/conversations.ts';
import type { TicketView } from '../../server/factory.ts';
import { t } from './i18n.ts';
import { agui, useShared } from './api.ts';
import { samePlace } from './ui.tsx';
import { useWorkbench } from './workbench.tsx';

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
      const target = ['path', 'file_path', 'pattern', 'glob'].flatMap((key) => (typeof input[key] === 'string' ? [input[key]] : [])).join(' ');
      return change(event.toolCallId, (part) => (part.kind === 'step' ? { ...part, target } : part));
    }
    case 'TOOL_CALL_RESULT': return change(event.toolCallId, (part) => (part.kind === 'step' ? { ...part, state: event.content === 'fertig' ? 'fertig' : 'fehler' } : part));
    default: return parts;
  }
}

interface Chat {
  conversation: ConversationState | null;
  live: LivePart[];
  /** Beginn der laufenden Antwort in Millisekunden. */
  since: number | null;
  text: string;
  setText(text: string): void;
  /** Ticket, dessen Refinement das nächste Absenden beginnt. null: nur fragen. */
  refine: number | null;
  setRefine(ticket: number | null): void;
  /** Angeheftet, zusätzlich zu dem, was im Editor offen ist. */
  pinned: ContextInput[];
  togglePin(ref: ContextInput): void;
  followEditor: boolean;
  setFollowEditor(follow: boolean): void;
  context: ContextInput[];
  sending: boolean;
  error: string | null;
  send(text?: string): Promise<void>;
  show(id: string | null): void;
  prepareRefinement(ticket: TicketView): void;
}

const Context = createContext<Chat | null>(null);
export const useChat = () => use(Context)!;
const KEY = 'factory.chat';

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { conversations } = useShared();
  const { focus, setLayout } = useWorkbench();
  const [active, setActive] = useState<string | null>(() => localStorage.getItem(KEY));
  const [lives, setLives] = useState<Record<string, LivePart[]>>({});
  const [starts, setStarts] = useState<Record<string, number>>({});
  const [text, setText] = useState('');
  const [refine, setRefine] = useState<number | null>(null);
  const [pinned, setPinned] = useState<ContextInput[]>([]);
  const [followEditor, setFollowEditor] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reading = useRef(new Set<string>());
  const conversation = conversations?.find((entry) => entry.id === active) ?? null;
  const context = [...(focus && followEditor ? [focus] : []), ...pinned.filter((ref) => !(focus && followEditor && samePlace(ref, focus)))];

  const activate = useCallback((id: string | null) => {
    setActive(id);
    setError(null);
    if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY);
  }, []);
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

  const send = async (value = text) => {
    if (!value.trim() || sending) return;
    const id = conversation?.id ?? crypto.randomUUID();
    setSending(true);
    setError(null);
    try {
      await follow(id, (onEvent) => agui.send({ threadId: id, text: value, context, refine: conversation ? null : refine }, onEvent), () => {
        activate(id);
        setSending(false);
        setText((current) => (current === value ? '' : current));
        if (!conversation) setRefine(null);
      });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSending(false);
    }
  };
  const show = (id: string | null) => { activate(id); setLayout({ chatOpen: true }); };
  return (
    <Context value={{
      conversation, live: (conversation && lives[conversation.id]) ?? [], since: (conversation && starts[conversation.id]) ?? null, text, setText, refine, setRefine, pinned, followEditor, setFollowEditor, context, sending, error, send, show,
      togglePin: (ref) => setPinned((current) => (current.some((entry) => samePlace(entry, ref)) ? current.filter((entry) => !samePlace(entry, ref)) : [...current, ref])),
      prepareRefinement: (ticket) => {
        show(null);
        setRefine(ticket.number);
        setText(ticket.type === 'Feature' ? t('Refine dieses Feature mit seinen Stories.', 'Refine this feature and its stories.') : t('Refine dieses Ticket.', 'Refine this ticket.'));
        setTimeout(() => document.getElementById('chat-eingabe')?.focus());
      },
    }}>{children}</Context>
  );
}
