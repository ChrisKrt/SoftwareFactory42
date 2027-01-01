import { useCallback, useEffect, useState } from 'react';
import type { PullRequestStatus } from '../../server/backlog.ts';
import { api, useAction } from './api.ts';

const CHECKS = { läuft: 'läuft', bestanden: 'bestanden', fehlgeschlagen: 'fehlgeschlagen', neutral: 'übersprungen' } as const;

/** Zeigt den PR aus GitHub. Einen Merge-Knopf gibt es absichtlich nicht (CON-002). */
export function PullRequestPanel({ feature, onCompleted }: { feature: number; onCompleted(): Promise<void> }) {
  const [pull, setPull] = useState<PullRequestStatus | null | undefined>(undefined);
  const [result, setResult] = useState<string | null>(null);
  const { busy, error, perform } = useAction();
  const load = useCallback(() => perform(async () => setPull((await api.pullRequest(feature)).pullRequest)), [feature, perform]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <section className="panel" aria-label="Pull Request">
      <h3>Pull Request</h3>
      {pull === undefined && !error && <p className="empty">Wird geladen …</p>}
      {pull === null && <p className="empty">Noch kein Pull Request</p>}
      {pull && (
        <>
          <p><a href={pull.url} target="_blank" rel="noreferrer">#{pull.number} {pull.title}</a> <span className="pill">{pull.state}</span></p>
          <dl>
            <dt>Checks</dt>
            <dd>{pull.checks.length ? <ul>{pull.checks.map((check) => <li key={check.name} data-state={check.state}>{check.url ? <a href={check.url} target="_blank" rel="noreferrer">{check.name}</a> : check.name}: {CHECKS[check.state]}</li>)}</ul> : 'Keine gemeldet'}</dd>
            <dt>Freigaben</dt>
            <dd>{pull.approvedBy.join(', ') || 'Noch keine für den aktuellen Stand'}</dd>
            {pull.changesRequestedBy.length > 0 && <><dt>Änderungen verlangt</dt><dd>{pull.changesRequestedBy.join(', ')}</dd></>}
          </dl>
          {pull.state === 'offen' && <p className="small">Prüfe den PR in GitHub, gib ihn frei und nutze dort „Rebase and merge“.</p>}
          {pull.state === 'gemergt' && !result && <button type="button" className="primary" disabled={busy} onClick={() => void perform(async () => {
            const { closed, remaining } = await api.completeFeature(feature);
            setResult(`Geschlossen: ${closed.map((number) => `#${number}`).join(', ') || 'nichts'}.${remaining.length ? ` Das Feature bleibt offen wegen ${remaining.map((number) => `#${number}`).join(', ')}.` : ''}`);
            await onCompleted();
          })}>Erledigte Tickets schließen</button>}
          {result && <p role="status">{result}</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
