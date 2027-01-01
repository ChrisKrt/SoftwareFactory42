import { useState } from 'react';
import { LENSES } from '@factory/workflow/lenses';
import { phasesOf } from '@factory/workflow/model';
import type { Finding, HumanAnswer, HumanRequest, Outcome, Phase, RunState } from '@factory/workflow/model';
import { api, useAction, useShared } from './api.ts';
import { PullRequestPanel } from './pull-request.tsx';

const PHASE_LABEL: Record<Phase, string> = {
  planung: 'Planung', planreview: 'Planreview', tests: 'Tests zuerst', implementierung: 'Implementierung', review: 'Reviews', 'pull-request': 'Pull Request',
};
const OUTCOME_LABEL: Record<Outcome, string> = {
  läuft: 'läuft', 'pr-offen': 'PR offen', übergeben: 'an dich übergeben', ungültig: 'ungültig', abgebrochen: 'abgebrochen',
};
const time = new Intl.DateTimeFormat('de-DE', { timeStyle: 'medium' });
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const plainTitle = (title: string) => title.replace(/^\[Feature\]\s*/i, '');

function OutcomePill({ run }: { run: RunState }) {
  return <span className="pill" data-outcome={run.waiting.length ? 'wartet' : run.outcome}>{run.waiting.length ? 'wartet auf dich' : OUTCOME_LABEL[run.outcome]}</span>;
}

export function RunList() {
  const { runs } = useShared();
  return (
    <>
      <div className="bar"><h1>Läufe</h1></div>
      {runs === null ? <p className="empty">Läufe werden geladen …</p> : runs.length === 0 ? (
        <p className="empty">Seit dem Start des Dashboards gab es keinen Run. Öffne im <a href="#/backlog">Backlog</a> ein Feature in „Ready“ und starte es.</p>
      ) : (
        <ul className="runs">{runs.map((run) => (
          <li key={run.id}><a href={`#/laeufe/${run.id}`}><strong>#{run.feature.number} {plainTitle(run.feature.title)}</strong><OutcomePill run={run} /><span>{PHASE_LABEL[run.phase]} · {run.startedBy} · {day.format(new Date(run.startedAt))}</span></a></li>
        ))}</ul>
      )}
    </>
  );
}

export function RunPage({ id }: { id: string }) {
  const { runs, reload } = useShared();
  const { busy, error, perform } = useAction();
  const [asking, setAsking] = useState(false);
  const run = runs?.find((entry) => entry.id === id);
  if (!run) return <p className="empty">{runs ? 'Diesen Run gibt es nicht mehr. Läufe liegen nur im Speicher des Dashboards, Branch und Pull Request bleiben erhalten.' : 'Run wird geladen …'}</p>;
  const running = run.outcome === 'läuft';
  const phases = phasesOf(run.planning);
  const current = phases.indexOf(run.phase);

  return (
    <div className="run">
      <div className="bar">
        <h1>#{run.feature.number} {plainTitle(run.feature.title)}</h1>
        <OutcomePill run={run} />
        {running && (asking
          ? <span className="confirm"><button type="button" disabled={busy} onClick={() => void perform(() => api.cancelRun(id))}>Run wirklich abbrechen</button><button type="button" onClick={() => setAsking(false)}>Weiterlaufen lassen</button></span>
          : <button type="button" onClick={() => setAsking(true)}>Abbrechen …</button>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <ol className="phases" aria-label="Phasen">
        {phases.map((phase, index) => {
          const state = index < current || run.outcome === 'pr-offen' ? 'fertig' : index > current ? 'offen' : running ? 'aktuell' : 'gestoppt';
          return <li key={phase} data-state={state} aria-current={state === 'aktuell' ? 'step' : undefined}>{PHASE_LABEL[phase]}<span className="sr"> ({state})</span></li>;
        })}
      </ol>

      <div aria-live="polite">{run.waiting.map((request) => <Request key={request.id} run={run.id} request={request} />)}</div>
      {run.reason && (
        <section className="panel stop" aria-label="Ergebnis">
          <h2>Run {OUTCOME_LABEL[run.outcome]}</h2>
          <p>{run.reason}</p>
          <p className="small">Der Branch <code>{run.branch}</code> liegt unter <code>{run.worktree}</code>. Ein Neustart beginnt mit einem neuen Branch auf dem aktuellen main.</p>
        </section>
      )}
      {run.pullRequest && <PullRequestPanel feature={run.feature.number} onCompleted={reload} />}

      <div className="columns">
        <section className="panel">
          <h2>Akzeptanzkriterien</h2>
          <ul className="criteria">{run.criteria.map((criterion) => (
            <li key={criterion.id} data-state={criterion.status ?? 'offen'}>
              <span>{criterion.id} {criterion.title}</span>
              <span className="small">{criterion.test ? <>{criterion.test.name} · <b>{criterion.status}</b></> : 'Noch kein Test'}</span>
            </li>
          ))}</ul>
        </section>
        <section className="panel">
          <h2>Verlauf</h2>
          <ol className="events" reversed tabIndex={0} aria-label="Verlauf, neueste zuerst">{run.events.toReversed().map((event, index) => <li key={run.events.length - index} data-level={event.level}><time dateTime={event.at}>{time.format(new Date(event.at))}</time> {event.text}</li>)}</ol>
        </section>
      </div>
      <Reviews run={run} />
      <p className="small">Gestartet von {run.startedBy} am {day.format(new Date(run.startedAt))} auf {run.baseCommit.slice(0, 8)}, Branch <code>{run.branch}</code></p>
    </div>
  );
}

function Request({ run, request }: { run: string; request: HumanRequest }) {
  const { busy, error, perform } = useAction();
  const [text, setText] = useState('');
  const send = (answer: HumanAnswer) => void perform(() => api.answer(run, request.id, answer));
  return (
    <section className="panel ask" aria-label="Rückfrage">
      {request.kind === 'shell' && (
        <>
          <h2>Shell-Befehl erlauben?</h2>
          <p>{request.role}</p>
          <pre>{request.command}</pre>
          <footer><button type="button" className="primary" disabled={busy} onClick={() => send({ kind: 'shell', allow: true })}>Erlauben</button><button type="button" disabled={busy} onClick={() => send({ kind: 'shell', allow: false })}>Ablehnen</button></footer>
        </>
      )}
      {request.kind === 'entscheidung' && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); send({ kind: 'entscheidung', text }); }}>
          <h2>Deine Entscheidung ist gefragt</h2>
          <label>{request.question}<textarea rows={3} required value={text} onChange={(event) => setText(event.target.value)} /></label>
          <footer><button type="submit" className="primary" disabled={busy}>Entscheidung übergeben</button></footer>
        </form>
      )}
      {request.kind === 'findings' && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); send({ kind: 'findings', decision: 'akzeptieren', reason: text }); }}>
          <h2>Offene Hinweise akzeptieren oder beheben lassen?</h2>
          <ul className="findings">{request.findings.map((finding) => <FindingItem key={finding.id} finding={finding} showLens />)}</ul>
          <label>Begründung für die Akzeptanz<textarea rows={2} required value={text} onChange={(event) => setText(event.target.value)} /></label>
          <footer><button type="submit" className="primary" disabled={busy}>Mit Begründung akzeptieren</button><button type="button" disabled={busy} onClick={() => send({ kind: 'findings', decision: 'beheben' })}>Beheben lassen</button></footer>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function FindingItem({ finding, showLens = false }: { finding: Finding; showLens?: boolean }) {
  return (
    <li data-severity={finding.severity}>
      <strong>{finding.severity === 'blocker' ? 'Blocker' : 'Hinweis'}: {finding.title}</strong>
      <span>{finding.detail}</span>
      <span className="small">{[showLens ? LENSES.find((lens) => lens.id === finding.lens)?.title : null, finding.file && `${finding.file}${finding.line ? `:${finding.line}` : ''}`, finding.relatesTo, finding.evidence].filter(Boolean).join(' · ')}</span>
    </li>
  );
}

function Reviews({ run }: { run: RunState }) {
  const [selected, setSelected] = useState<number | null>(null);
  const round = run.rounds.find((entry) => entry.number === selected) ?? run.rounds.at(-1);
  if (!round) return null;
  return (
    <section className="panel" aria-label="Reviews">
      <div className="bar">
        <h2>Reviews</h2>
        <div className="segments" role="group" aria-label="Review-Runde">
          {run.rounds.map((entry) => <button key={entry.number} type="button" aria-pressed={entry === round} onClick={() => setSelected(entry.number)}>Runde {entry.number}</button>)}
        </div>
        <span className="small">Stand {round.commit.slice(0, 8)}</span>
      </div>
      <ul className="lenses">{LENSES.map((lens) => {
        const result = round.lenses.find((entry) => entry.lens === lens.id)!;
        const blocker = result.findings.some((finding) => finding.severity === 'blocker');
        const state = result.state !== 'fertig' ? result.state : blocker ? 'Blocker' : result.findings.length ? 'Hinweis' : 'ohne Befund';
        return (
          <li key={lens.id} data-state={state}>
            <span className="lens"><strong>{lens.title}</strong><span className="pill">{state}</span></span>
            {result.findings.length > 0 && <ul className="findings">{result.findings.map((finding) => <FindingItem key={finding.id} finding={finding} />)}</ul>}
            {result.state === 'fertig' && <details><summary>Prüfumfang</summary><p>Geprüft: {result.checked}</p><p>Nicht geprüft: {result.notChecked || 'nichts genannt'}</p></details>}
          </li>
        );
      })}</ul>
      {run.accepted.length > 0 && <><h3>Akzeptierte Hinweise</h3><ul>{run.accepted.map((entry) => <li key={entry.finding.id}>{entry.finding.title}: {entry.reason} ({entry.acceptedBy})</li>)}</ul></>}
    </section>
  );
}
