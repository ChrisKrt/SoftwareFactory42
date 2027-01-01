import { createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import type { HumanAnswer, RunState, Ticket } from '@factory/workflow';
import type { Overview } from '../../server/factory.ts';
import type { PullRequestStatus } from '../../server/backlog.ts';
import type { SpecHit, SpecPage } from '../../server/spec.ts';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { 'x-factory': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => { throw new Error('Das Dashboard antwortet nicht. Läuft der lokale Server noch?'); });
  const result = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Fehler ${response.status}`);
  return result as T;
}

export type TicketChange =
  | { kind: 'status'; status: string }
  | { kind: 'sprint'; sprint: string | null }
  | { kind: 'assignees'; assignees: string[] }
  | { kind: 'content'; title: string; body: string };

export const api = {
  overview: () => request<Overview>('GET', '/overview'),
  createTicket: (ticket: { type: string; title: string; body: string; parent: number | null }) => request<Ticket>('POST', '/tickets', ticket),
  changeTicket: (number: number, change: TicketChange) => request<object>('PATCH', `/tickets/${number}`, change),
  obsolete: (number: number, copy: boolean) => request<{ replacement: Ticket | null }>('POST', `/tickets/${number}/obsolete`, { copy }),
  startFeature: (number: number) => request<RunState>('POST', `/features/${number}/start`),
  completeFeature: (number: number) => request<{ closed: number[]; remaining: number[] }>('POST', `/features/${number}/complete`),
  pullRequest: (number: number) => request<{ pullRequest: PullRequestStatus | null }>('GET', `/features/${number}/pull-request`),
  cancelRun: (id: string) => request<object>('POST', `/runs/${id}/cancel`),
  answer: (run: string, id: string, answer: HumanAnswer) => request<object>('POST', `/runs/${run}/answers/${id}`, answer),
  searchSpec: (query: string) => request<SpecHit[]>('GET', `/spec?q=${encodeURIComponent(query)}`),
  specPage: (id: string) => request<SpecPage>('GET', `/spec/${encodeURIComponent(id)}`),
};

export interface Shared {
  overview: Overview | null;
  /** null, solange die Live-Verbindung noch keinen Stand geliefert hat. */
  runs: RunState[] | null;
  connected: boolean;
  error: string | null;
  reload(): Promise<void>;
}

const SharedContext = createContext<Shared | null>(null);
export const SharedProvider = SharedContext.Provider;

export function useShared(): Shared {
  const shared = use(SharedContext);
  if (!shared) throw new Error('SharedProvider fehlt.');
  return shared;
}

export function useSharedState(): Shared {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [runs, setRuns] = useState<RunState[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const next = await api.overview();
      if (ticket !== latest.current) return;
      setOverview(next);
      setError(null);
    } catch (cause) {
      if (ticket === latest.current) setError((cause as Error).message);
    }
  }, []);

  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  useEffect(() => {
    const source = new EventSource('/api/events');
    source.addEventListener('open', () => setConnected(true));
    source.addEventListener('error', () => setConnected(false));
    source.addEventListener('runs', (event) => setRuns(JSON.parse(event.data) as RunState[]));
    source.addEventListener('run', (event) => {
      const next = JSON.parse(event.data) as RunState;
      setRuns((current) => {
        const known = current ?? [];
        return known.some((run) => run.id === next.id) ? known.map((run) => (run.id === next.id ? next : run)) : [next, ...known];
      });
    });
    return () => source.close();
  }, []);

  // Start und Ende eines Runs ändern Ticketstatus.
  const outcomes = runs?.map((run) => run.outcome).join() ?? '';
  useEffect(() => {
    if (!outcomes) return undefined;
    const timer = setTimeout(() => void reload(), 400);
    return () => clearTimeout(timer);
  }, [outcomes, reload]);

  return { overview, runs, connected, error, reload };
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
