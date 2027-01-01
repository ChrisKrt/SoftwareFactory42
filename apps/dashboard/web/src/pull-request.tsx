import { useCallback, useEffect, useState } from 'react';
import type { PullRequestStatus } from '../../server/backlog.ts';
import { t } from './i18n.ts';
import { api, useAction } from './api.ts';

const CHECKS = { läuft: t('läuft', 'running'), bestanden: t('bestanden', 'passed'), fehlgeschlagen: t('fehlgeschlagen', 'failed'), neutral: t('übersprungen', 'skipped') };

const STATES: Record<string, string> = { offen: t('offen', 'open'), gemergt: t('gemergt', 'merged'), geschlossen: t('geschlossen', 'closed') };

/** Stand des PR zum Run. Review und Merge liegen im Bereich Pull Requests. */
export function PullRequestPanel({ feature }: { feature: number }) {
  const [pull, setPull] = useState<PullRequestStatus | null | undefined>(undefined);
  const { error, perform } = useAction();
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
          <p><a href={`#/pull-requests/${pull.number}`}>#{pull.number} {pull.title}</a> <span className="pill">{STATES[pull.state] ?? pull.state}</span></p>
          <dl>
            <dt>Checks</dt>
            <dd>{pull.checks.length ? <ul>{pull.checks.map((check) => <li key={check.name} data-state={check.state}>{check.url ? <a href={check.url} target="_blank" rel="noreferrer">{check.name}</a> : check.name}: {CHECKS[check.state]}</li>)}</ul> : t('Keine gemeldet', 'None reported')}</dd>
            <dt>{t('Freigaben', 'Approvals')}</dt>
            <dd>{pull.approvedBy.join(', ') || t('Noch keine für den aktuellen Stand', 'None yet for the current state')}</dd>
            {pull.changesRequestedBy.length > 0 && <><dt>{t('Änderungen verlangt', 'Changes requested')}</dt><dd>{pull.changesRequestedBy.join(', ')}</dd></>}
          </dl>
          {pull.state === 'offen' && <p className="small">{t('Öffne ihn, um die Änderungen zu prüfen, freizugeben und zu mergen.', 'Open it to review the changes, approve and merge.')}</p>}
          {pull.state === 'gemergt' && <p className="small">{t('Der Merge hat die verlinkten Stories und Tasks geschlossen. Das Feature folgt von selbst, sobald keine Story mehr offen ist.', 'The merge closed the linked stories and tasks. The feature follows by itself once no story is open.')}</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
