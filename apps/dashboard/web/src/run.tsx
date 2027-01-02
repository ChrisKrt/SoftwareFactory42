import { useState } from 'react';
import { LENSES } from '@factory/workflow/lenses';
import { phasesOf } from '@factory/workflow/model';
import type { Finding, HumanAnswer, HumanRequest, Outcome, Phase, RunState, TestStatus } from '@factory/workflow/model';
import { t, locale } from './i18n.ts';
import { api, useAction, useShared } from './api.ts';
import { Icon, plainTitle } from './ui.tsx';
import { useWorkbench } from './workbench.tsx';
import { PullRequestPanel } from './pull-request.tsx';

const PHASE_LABEL: Record<Phase, string> = {
  planung: t('Planung', 'Planning'), planreview: t('Planreview', 'Plan review'), tests: t('Tests zuerst', 'Tests first'), implementierung: t('Implementierung', 'Implementation'), review: 'Reviews', 'pull-request': 'Pull Request',
};
const OUTCOME_LABEL: Record<Outcome, string> = {
  läuft: t('läuft', 'running'), 'pr-offen': t('PR offen', 'PR open'), übergeben: t('an dich übergeben', 'handed over to you'), ungültig: t('ungültig', 'invalid'), abgebrochen: t('abgebrochen', 'cancelled'),
};
const PROGRESS = { fertig: t('fertig', 'done'), offen: t('offen', 'pending'), aktuell: t('aktuell', 'current'), gestoppt: t('gestoppt', 'stopped') };
const TEST: Record<TestStatus, string> = { bestanden: t('bestanden', 'passed'), fehlgeschlagen: t('fehlgeschlagen', 'failed'), 'nicht ausführbar': t('nicht ausführbar', 'not executable') };
const time = new Intl.DateTimeFormat(locale, { timeStyle: 'medium' });
const day = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });

function OutcomePill({ run }: { run: RunState }) {
  return <span className="pill" data-outcome={run.waiting.length ? 'wartet' : run.outcome}>{run.waiting.length ? t('wartet auf dich', 'waiting for you') : OUTCOME_LABEL[run.outcome]}</span>;
}

export function RunTree() {
  const { runs } = useShared();
  const { path } = useWorkbench();
  if (!runs?.length) return <p className="empty">{runs ? t('Noch kein Run seit dem Start', 'No run since the start') : t('Läufe werden geladen …', 'Loading runs …')}</p>;
  return (
    <nav aria-label={t('Läufe', 'Runs')} className="tree"><ul>{runs.map((run) => (
      <li key={run.id}><a className="row" href={`#/laeufe/${run.id}`} aria-current={path === `laeufe/${run.id}` ? 'page' : undefined}>
        <span className="type" data-outcome={run.waiting.length ? 'wartet' : run.outcome}><Icon name={run.waiting.length ? 'bell-dot' : run.outcome === 'läuft' ? 'sync' : run.outcome === 'pr-offen' ? 'git-pull-request' : 'error'} spin={run.outcome === 'läuft' && !run.waiting.length} /></span>
        <span className="row-id">#{run.feature.number}</span><span className="row-text">{plainTitle(run.feature.title)}</span><span className="sr">{run.waiting.length ? t('wartet auf dich', 'waiting for you') : OUTCOME_LABEL[run.outcome]}</span>
      </a></li>
    ))}</ul></nav>
  );
}

export function RunList() {
  const { runs } = useShared();
  return (
    <div className="page">
      <h1>{t('Läufe', 'Runs')}</h1>
      {runs === null ? <p className="empty">{t('Läufe werden geladen …', 'Loading runs …')}</p> : runs.length === 0 ? (
        <p className="lead">{t('Seit dem Start des Dashboards gab es keinen Run. Öffne ein Feature in „Ready“ und starte es:', 'There has been no run since the dashboard started. Open a feature in “Ready” and start it:')} <a href="#/backlog">Backlog</a></p>
      ) : (
        <ul className="runs">{runs.map((run) => (
          <li key={run.id}><a href={`#/laeufe/${run.id}`}><strong>#{run.feature.number} {plainTitle(run.feature.title)}</strong><OutcomePill run={run} /><span>{PHASE_LABEL[run.phase]} · {run.startedBy} · {day.format(new Date(run.startedAt))}</span></a></li>
        ))}</ul>
      )}
    </div>
  );
}

export function RunPage({ id }: { id: string }) {
  const { runs } = useShared();
  const { busy, error, perform } = useAction();
  const [asking, setAsking] = useState(false);
  const run = runs?.find((entry) => entry.id === id);
  if (!run) return <p className="empty">{runs ? t('Diesen Run gibt es nicht mehr. Läufe liegen nur im Speicher des Dashboards, Branch und Pull Request bleiben erhalten.', 'This run no longer exists. Runs are only kept in the dashboard\'s memory; branch and pull request remain.') : t('Run wird geladen …', 'Loading run …')}</p>;
  const running = run.outcome === 'läuft';
  const phases = phasesOf(run.planning, run.kind);
  const current = phases.indexOf(run.phase);

  return (
    <div className="page wide run">
      <div className="bar">
        <h1>#{run.feature.number} {plainTitle(run.feature.title)}</h1>
        <OutcomePill run={run} />
        {running && (asking
          ? <span className="confirm"><button type="button" disabled={busy} onClick={() => void perform(() => api.cancelRun(id))}>{t('Run wirklich abbrechen', 'Yes, cancel the run')}</button><button type="button" onClick={() => setAsking(false)}>{t('Weiterlaufen lassen', 'Keep running')}</button></span>
          : <button type="button" onClick={() => setAsking(true)}>{t('Abbrechen …', 'Cancel …')}</button>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <ol className="phases" aria-label={t('Phasen', 'Phases')}>
        {phases.map((phase, index) => {
          const state = index < current || run.outcome === 'pr-offen' ? 'fertig' : index > current ? 'offen' : running ? 'aktuell' : 'gestoppt';
          return <li key={phase} data-state={state} aria-current={state === 'aktuell' ? 'step' : undefined}>{PHASE_LABEL[phase]}<span className="sr"> ({PROGRESS[state]})</span></li>;
        })}
      </ol>

      <div aria-live="polite">{run.waiting.map((request) => <Request key={request.id} run={run.id} request={request} />)}</div>
      {run.reason && (
        <section className="panel stop" aria-label={t('Ergebnis', 'Result')}>
          <h2>Run {OUTCOME_LABEL[run.outcome]}</h2>
          <p>{run.reason}</p>
          <p className="small">{t('Der Branch', 'The branch')} <code>{run.branch}</code> {t('liegt unter', 'is checked out at')} <code>{run.worktree}</code>. {t('Ein Neustart beginnt mit einem neuen Branch auf dem aktuellen main.', 'A restart begins with a new branch on the current main.')}</p>
        </section>
      )}
      {run.pullRequest && <PullRequestPanel feature={run.feature.number} />}

      <div className="columns">
        {run.kind !== 'chore' && <section className="panel">
          <h2>{t('Akzeptanzkriterien', 'Acceptance criteria')}</h2>
          <ul className="criteria">{run.criteria.map((criterion) => (
            <li key={criterion.id} data-state={criterion.status ?? 'offen'}>
              <span>{criterion.id} {criterion.title}</span>
              <span className="small">{criterion.test ? <>{criterion.test.name} · <b>{criterion.status && TEST[criterion.status]}</b></> : t('Noch kein Test', 'No test yet')}</span>
            </li>
          ))}</ul>
        </section>}
        <section className="panel">
          <h2>{t('Verlauf', 'Log')}</h2>
          <ol className="events" reversed tabIndex={0} aria-label={t('Verlauf, neueste zuerst', 'Log, newest first')}>{run.events.toReversed().map((event, index) => <li key={run.events.length - index} data-level={event.level}><time dateTime={event.at}>{time.format(new Date(event.at))}</time> {event.text}</li>)}</ol>
        </section>
      </div>
      {run.stories.some((story) => story.tasks.length > 0) && (
        <section className="panel">
          <h2>{t('Aufgaben', 'Tasks')}</h2>
          {run.stories.filter((story) => story.tasks.length > 0).map((story) => (
            <div key={story.number}>
              <h3><a href={`#/tickets/${story.number}`}>#{story.number} {plainTitle(story.title)}</a></h3>
              <ul className="tasks">{story.tasks.map((task, index) => <li key={index}><Icon name="tasklist" />{task.number !== null && <span className="row-id">#{task.number}</span>} {task.title}</li>)}</ul>
            </div>
          ))}
        </section>
      )}
      <Reviews run={run} />
      <p className="small">{t('Gestartet von', 'Started by')} {run.startedBy}, {day.format(new Date(run.startedAt))}, {t('auf', 'on')} {run.baseCommit.slice(0, 8)}, Branch <code>{run.branch}</code></p>
    </div>
  );
}

function Request({ run, request }: { run: string; request: HumanRequest }) {
  const { busy, error, perform } = useAction();
  const [text, setText] = useState('');
  const send = (answer: HumanAnswer) => void perform(() => api.answer(run, request.id, answer));
  return (
    <section className="panel ask" aria-label={t('Rückfrage', 'Question')}>
      {request.kind === 'shell' && (
        <>
          <h2>{t('Shell-Befehl erlauben?', 'Allow shell command?')}</h2>
          <p>{request.role}</p>
          <pre>{request.command}</pre>
          <footer><button type="button" className="primary" disabled={busy} onClick={() => send({ kind: 'shell', allow: true })}>{t('Erlauben', 'Allow')}</button><button type="button" disabled={busy} onClick={() => send({ kind: 'shell', allow: false })}>{t('Ablehnen', 'Deny')}</button></footer>
        </>
      )}
      {request.kind === 'entscheidung' && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); send({ kind: 'entscheidung', text }); }}>
          <h2>{t('Deine Entscheidung ist gefragt', 'Your decision is needed')}</h2>
          <label>{request.question}<textarea rows={3} required value={text} onChange={(event) => setText(event.target.value)} /></label>
          <footer><button type="submit" className="primary" disabled={busy}>{t('Entscheidung übergeben', 'Submit decision')}</button></footer>
        </form>
      )}
      {request.kind === 'findings' && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); send({ kind: 'findings', decision: 'akzeptieren', reason: text }); }}>
          <h2>{t('Offene Hinweise akzeptieren oder beheben lassen?', 'Accept open warnings or have them fixed?')}</h2>
          <ul className="findings">{request.findings.map((finding) => <FindingItem key={finding.id} finding={finding} showLens />)}</ul>
          <label>{t('Begründung für die Akzeptanz', 'Reason for accepting')}<textarea rows={2} required value={text} onChange={(event) => setText(event.target.value)} /></label>
          <footer><button type="submit" className="primary" disabled={busy}>{t('Mit Begründung akzeptieren', 'Accept with reason')}</button><button type="button" disabled={busy} onClick={() => send({ kind: 'findings', decision: 'beheben' })}>{t('Beheben lassen', 'Have them fixed')}</button></footer>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function FindingItem({ finding, showLens = false }: { finding: Finding; showLens?: boolean }) {
  return (
    <li data-severity={finding.severity}>
      <strong>{finding.severity === 'blocker' ? 'Blocker' : t('Hinweis', 'Warning')}: {finding.title}</strong>
      <span>{finding.detail}</span>
      <span className="small">{[showLens ? LENSES.find((lens) => lens.id === finding.lens)?.title : null, finding.file && `${finding.file}${finding.line ? `:${finding.line}` : ''}`, finding.relatesTo, finding.evidence].filter(Boolean).join(' · ')}</span>
    </li>
  );
}

const LENS_STATE: Record<string, string> = { Hinweis: t('Hinweis', 'Warning'), 'ohne Befund': t('ohne Befund', 'no findings'), wartet: t('wartet', 'waiting'), läuft: t('läuft', 'running'), fehler: t('Fehler', 'error') };

function Reviews({ run }: { run: RunState }) {
  const [selected, setSelected] = useState<number | null>(null);
  const round = run.rounds.find((entry) => entry.number === selected) ?? run.rounds.at(-1);
  if (!round) return null;
  return (
    <section className="panel" aria-label="Reviews">
      <div className="bar">
        <h2>Reviews</h2>
        <div className="segments" role="group" aria-label={t('Review-Runde', 'Review round')}>
          {run.rounds.map((entry) => <button key={entry.number} type="button" aria-pressed={entry === round} onClick={() => setSelected(entry.number)}>{t('Runde', 'Round')} {entry.number}</button>)}
        </div>
        <span className="small">{t('Stand', 'At')} {round.commit.slice(0, 8)}</span>
      </div>
      <ul className="lenses">{LENSES.map((lens) => {
        const result = round.lenses.find((entry) => entry.lens === lens.id)!;
        const blocker = result.findings.some((finding) => finding.severity === 'blocker');
        const state = result.state !== 'fertig' ? result.state : blocker ? 'Blocker' : result.findings.length ? 'Hinweis' : 'ohne Befund';
        return (
          <li key={lens.id} data-state={state}>
            <span className="lens"><strong>{lens.title}</strong><span className="pill">{LENS_STATE[state] ?? state}</span></span>
            {result.findings.length > 0 && <ul className="findings">{result.findings.map((finding) => <FindingItem key={finding.id} finding={finding} />)}</ul>}
            {result.state === 'fertig' && <details><summary>{t('Prüfumfang', 'Scope of the review')}</summary><p>{t('Geprüft:', 'Checked:')} {result.checked}</p><p>{t('Nicht geprüft:', 'Not checked:')} {result.notChecked || t('nichts genannt', 'nothing stated')}</p></details>}
          </li>
        );
      })}</ul>
      {run.accepted.length > 0 && <><h3>{t('Akzeptierte Hinweise', 'Accepted warnings')}</h3><ul>{run.accepted.map((entry) => <li key={entry.finding.id}>{entry.finding.title}: {entry.reason} ({entry.acceptedBy})</li>)}</ul></>}
    </section>
  );
}
