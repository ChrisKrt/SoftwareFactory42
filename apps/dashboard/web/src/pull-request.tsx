import { useCallback, useEffect, useState } from 'react';
import type { PullRequestStatus } from '../../server/backlog.ts';
import { t } from './i18n.ts';
import { api, useAction } from './api.ts';

const CHECKS = { läuft: t('läuft', 'running'), bestanden: t('bestanden', 'passed'), fehlgeschlagen: t('fehlgeschlagen', 'failed'), neutral: t('übersprungen', 'skipped') };

const STATES: Record<string, string> = { offen: t('offen', 'open'), gemergt: t('gemergt', 'merged'), geschlossen: t('geschlossen', 'closed') };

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
      <h2>Pull Request</h2>
      {pull === undefined && !error && <p className="empty">{t('Wird geladen …', 'Loading …')}</p>}
      {pull === null && <p className="empty">{t('Noch kein Pull Request', 'No pull request yet')}</p>}
      {pull && (
        <>
          <p><a href={pull.url} target="_blank" rel="noreferrer">#{pull.number} {pull.title}</a> <span className="pill">{STATES[pull.state] ?? pull.state}</span></p>
          <dl>
            <dt>Checks</dt>
            <dd>{pull.checks.length ? <ul>{pull.checks.map((check) => <li key={check.name} data-state={check.state}>{check.url ? <a href={check.url} target="_blank" rel="noreferrer">{check.name}</a> : check.name}: {CHECKS[check.state]}</li>)}</ul> : t('Keine gemeldet', 'None reported')}</dd>
            <dt>{t('Freigaben', 'Approvals')}</dt>
            <dd>{pull.approvedBy.join(', ') || t('Noch keine für den aktuellen Stand', 'None yet for the current state')}</dd>
            {pull.changesRequestedBy.length > 0 && <><dt>{t('Änderungen verlangt', 'Changes requested')}</dt><dd>{pull.changesRequestedBy.join(', ')}</dd></>}
          </dl>
          {pull.state === 'offen' && <p className="small">{t('Prüfe den PR in GitHub, gib ihn frei und nutze dort „Rebase and merge“.', 'Review the PR on GitHub, approve it and use “Rebase and merge” there.')}</p>}
          {pull.state === 'gemergt' && !result && <button type="button" className="primary" disabled={busy} onClick={() => void perform(async () => {
            const { closed, remaining } = await api.completeFeature(feature);
            const list = (numbers: number[]) => numbers.map((number) => `#${number}`).join(', ');
            setResult(`${t('Geschlossen:', 'Closed:')} ${list(closed) || t('nichts', 'nothing')}.${remaining.length ? ` ${t('Das Feature bleibt offen wegen', 'The feature stays open because of')} ${list(remaining)}.` : ''}`);
            await onCompleted();
          })}>{t('Erledigte Tickets schließen', 'Close completed tickets')}</button>}
          {result && <p role="status">{result}</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
