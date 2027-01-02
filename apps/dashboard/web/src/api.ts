import { createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import type { AGUIEvent } from '@ag-ui/core';
import type { ConversationState, AgentId, Content, HumanAnswer, Language, PlanningMode, RunState, Ticket, View } from '@factory/workflow';
import type { Overview } from '../../server/factory.ts';
import type { Harness } from '../../server/harness.ts';
import type { CommitDetail, History } from '../../server/history.ts';
import type { Workflow } from '../../server/workflows.ts';
import type { PullRequestStatus } from '../../server/backlog.ts';
import type { ContextInput } from '../../server/conversations.ts';
import type { PullDetail, PullSummary, ReviewInput } from '../../server/pull-requests.ts';
import type { ModelCatalog } from '../../server/models.ts';
import type { ProviderInput } from '../../server/providers.ts';
import type { ModelUse } from '../../server/settings.ts';
import type { SpecHit, SpecPage } from '../../server/spec.ts';
import { applyLanguage, t } from './i18n.ts';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { 'x-factory': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => { throw new Error(t('Das Dashboard antwortet nicht. Läuft der lokale Server noch?', 'The dashboard is not responding. Is the local server still running?')); });
  const result = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(result.error ?? `${t('Fehler', 'Error')} ${response.status}`);
  return result as T;
}

/** Liest einen AG-UI-Strom bis zum Ende. Ohne laufende Antwort (204) kommt nichts. */
async function readRun(response: Response, onEvent: (event: AGUIEvent) => void): Promise<void> {
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? `${t('Fehler', 'Error')} ${response.status}`);
  if (!response.body) return;
  let rest = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
    const parts = (rest + chunk).split('\n\n');
    rest = parts.pop()!;
    for (const part of parts) if (part.startsWith('data: ')) onEvent(JSON.parse(part.slice(6)) as AGUIEvent);
  }
}

export interface ChatInput {
  threadId: string;
  text: string;
  context: ContextInput[];
  /** Ansicht, zu der ein neues Gespräch gehört. */
  view: View;
  /** Ausdrückliche Wahl der Person. null: Der Server nimmt den voreingestellten. */
  agent: AgentId | null;
}

export const agui = {
  send: async ({ threadId, text, context, view, agent }: ChatInput, onEvent: (event: AGUIEvent) => void) => readRun(await fetch('/api/agui', {
    method: 'POST',
    headers: { 'x-factory': '1', 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({
      threadId, runId: crypto.randomUUID(), state: null, tools: [],
      messages: [{ id: crypto.randomUUID(), role: 'user', content: text }],
      context: context.map((entry) => ({ description: entry.kind, value: JSON.stringify(entry) })),
      forwardedProps: { view, ...(agent ? { agent } : {}) },
    }),
  }).catch(() => { throw new Error(t('Das Dashboard antwortet nicht. Läuft der lokale Server noch?', 'The dashboard is not responding. Is the local server still running?')); }), onEvent),
  attach: async (threadId: string, onEvent: (event: AGUIEvent) => void) => readRun(await fetch(`/api/agui/${threadId}`), onEvent),
};

export type TicketChange =
  | { kind: 'status'; status: string }
  | { kind: 'sprint'; sprint: string | null }
  | { kind: 'assignees'; assignees: string[] }
  | { kind: 'content'; title: string; body: string };

export const api = {
  setLanguage: (language: Language) => request<object>('PUT', '/language', { language }),
  overview: () => request<Overview>('GET', '/overview'),
  models: (refresh: boolean) => request<ModelCatalog>('GET', `/models${refresh ? '?neu=1' : ''}`),
  selectModel: (use: ModelUse, model: string) => request<object>('PUT', '/models/selection', { use, model }),
  saveProvider: (provider: ProviderInput) => request<object>('POST', '/providers', provider),
  discoverModels: (provider: ProviderInput) => request<string[]>('POST', '/providers/models', provider),
  removeProvider: (id: string) => request<object>('DELETE', `/providers/${id}`),
  createTicket: (ticket: { type: string | null; title: string; body: string; parent: number | null }) => request<Ticket>('POST', '/tickets', ticket),
  changeTicket: (number: number, change: TicketChange) => request<object>('PATCH', `/tickets/${number}`, change),
  acceptTicket: (number: number, type: string, parent: number | null) => request<object>('POST', `/tickets/${number}/accept`, { type, parent }),
  rejectTicket: (number: number, reason: string) => request<object>('POST', `/tickets/${number}/reject`, { reason }),
  obsolete: (number: number, copy: boolean) => request<{ replacement: Ticket | null }>('POST', `/tickets/${number}/obsolete`, { copy }),
  startFeature: (number: number, planning: PlanningMode) => request<RunState>('POST', `/features/${number}/start`, { planning }),
  startBug: (number: number, planning: PlanningMode) => request<RunState>('POST', `/bugs/${number}/start`, { planning }),
  startChore: (number: number, planning: PlanningMode) => request<RunState>('POST', `/chores/${number}/start`, { planning }),
  pullRequest: (number: number) => request<{ pullRequest: PullRequestStatus | null }>('GET', `/features/${number}/pull-request`),
  cancelRun: (id: string) => request<object>('POST', `/runs/${id}/cancel`),
  answer: (run: string, id: string, answer: HumanAnswer) => request<object>('POST', `/runs/${run}/answers/${id}`, answer),
  conversationAction: (id: string, action: 'retry' | 'stop') => request<object>('POST', `/conversations/${id}/${action}`),
  settleProposals: (id: string, ids: string[], action: 'übernehmen' | 'verwerfen', edited?: Content) => request<{ settled: number; failed: number }>('POST', `/conversations/${id}/proposals`, { ids, action, ...(edited ? { edited } : {}) }),
  pullRequests: () => request<PullSummary[]>('GET', '/pull-requests'),
  pullRequestDetail: (number: number) => request<PullDetail>('GET', `/pull-requests/${number}`),
  reviewPullRequest: (number: number, review: ReviewInput) => request<object>('POST', `/pull-requests/${number}/reviews`, review),
  replyToComment: (number: number, comment: number, body: string) => request<object>('POST', `/pull-requests/${number}/comments/${comment}/replies`, { body }),
  mergePullRequest: (number: number, head: string, exception: boolean) => request<object>('POST', `/pull-requests/${number}/merge`, { head, exception }),
  harness: () => request<Harness>('GET', '/harness'),
  harnessFile: (path: string) => request<{ path: string; text: string }>('GET', `/harness/file?path=${encodeURIComponent(path)}`),
  history: (limit: number) => request<History>('GET', `/git?limit=${limit}`),
  commit: (hash: string) => request<CommitDetail>('GET', `/git/${hash}`),
  workflows: () => request<Workflow[]>('GET', '/workflows'),
  searchSpec: (query: string) => request<SpecHit[]>('GET', `/spec?q=${encodeURIComponent(query)}`),
  specPage: (id: string) => request<SpecPage>('GET', `/spec/${encodeURIComponent(id)}`),
};

export interface Shared {
  overview: Overview | null;
  /** null, solange die Live-Verbindung noch keinen Stand geliefert hat. */
  runs: RunState[] | null;
  conversations: ConversationState[] | null;
  /** Alle Seiten der Spezifikation. */
  pages: SpecHit[] | null;
  /** Offene und zuletzt erledigte Pull Requests. */
  pulls: PullSummary[] | null;
  /** Wählbare Modelle und eigene Anbieter. */
  models: ModelCatalog | null;
  connected: boolean;
  error: string | null;
  reload(): Promise<void>;
  /** `refresh` fragt auch GitHub neu, sonst gilt dessen Liste zehn Minuten. */
  reloadModels(refresh?: boolean): Promise<void>;
}

const SharedContext = createContext<Shared | null>(null);
export const SharedProvider = SharedContext.Provider;

export function useShared(): Shared {
  const shared = use(SharedContext);
  if (!shared) throw new Error('SharedProvider fehlt.');
  return shared;
}

function merge<T extends { id: string }>(current: T[] | null, next: T): T[] {
  const known = current ?? [];
  return known.some((entry) => entry.id === next.id) ? known.map((entry) => (entry.id === next.id ? next : entry)) : [next, ...known];
}

export function useSharedState(): Shared {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [runs, setRuns] = useState<RunState[] | null>(null);
  const [conversations, setConversations] = useState<ConversationState[] | null>(null);
  const [pages, setPages] = useState<SpecHit[] | null>(null);
  const [pulls, setPulls] = useState<PullSummary[] | null>(null);
  const [models, setModels] = useState<ModelCatalog | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reloadModels = useCallback((refresh = false) => api.models(refresh).then(setModels, () => {}), []);
  const reload = useCallback(async () => {
    const ticket = ++latest.current;
    void api.searchSpec('').then(setPages, () => {});
    void api.pullRequests().then((result) => { if (ticket === latest.current) setPulls(result); }, () => {});
    void reloadModels();
    try {
      const next = await api.overview();
      if (ticket !== latest.current) return;
      setOverview(next);
      // Die Wahl liegt auf dem Server, weil auch Commits und die KI ihr folgen. Der Browser merkt sie sich nur für den nächsten Start.
      applyLanguage(next.language);
      setError(null);
    } catch (cause) {
      if (ticket === latest.current) setError((cause as Error).message);
    }
  }, [reloadModels]);

  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    // Merges und Änderungen auf GitHub meldet niemand, deshalb fragt das Dashboard nach.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 45_000);
    return () => { window.removeEventListener('focus', onFocus); clearInterval(timer); };
  }, [reload]);

  useEffect(() => {
    const source = new EventSource('/api/events');
    source.addEventListener('open', () => setConnected(true));
    source.addEventListener('error', () => setConnected(false));
    source.addEventListener('runs', (event) => setRuns(JSON.parse(event.data) as RunState[]));
    source.addEventListener('run', (event) => setRuns((current) => merge(current, JSON.parse(event.data) as RunState)));
    source.addEventListener('conversations', (event) => setConversations(JSON.parse(event.data) as ConversationState[]));
    source.addEventListener('conversation', (event) => setConversations((current) => merge(current, JSON.parse(event.data) as ConversationState)));
    return () => source.close();
  }, []);

  // Start und Ende eines Runs ändern Ticketstatus, übernommene Vorschläge ändern Inhalte.
  const outcomes = [...(runs ?? []).map((run) => run.outcome), ...(conversations ?? []).map((entry) => entry.messages.reduce((sum, message) => sum + message.proposals.filter((entry) => entry.state === 'übernommen').length, 0))].join();
  useEffect(() => {
    if (!outcomes) return undefined;
    const timer = setTimeout(() => void reload(), 400);
    return () => clearTimeout(timer);
  }, [outcomes, reload]);

  return { overview, runs, conversations, pages, pulls, models, connected, error, reload, reloadModels };
}

/** Führt eine Aktion aus und hält Ladezustand und Fehlermeldung für die Oberfläche. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const perform = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, perform };
}
