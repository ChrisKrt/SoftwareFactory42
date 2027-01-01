import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ISSUE_TYPES, PLANNING_MODES } from '@factory/workflow/model';
import type { IssueType, PlanningMode } from '@factory/workflow/model';
import type { TicketView } from '../../server/factory.ts';
import { familyOf, refinementProblem } from '@factory/workflow/refinement';
import { api, useAction, useShared } from './api.ts';
import { StartConversation } from './conversation.tsx';
import { PullRequestPanel } from './pull-request.tsx';

function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose}>
      <header><h2>{title}</h2><button type="button" onClick={() => ref.current!.close()}>Schließen</button></header>
      {children}
    </dialog>
  );
}

export function TicketDialog({ ticket, onOpen, onClose }: { ticket: TicketView; onOpen(number: number): void; onClose(): void }) {
  const { overview, runs, reload } = useShared();
  const { busy, error, perform } = useAction();
  const [editing, setEditing] = useState(false);
  const [assignees, setAssignees] = useState(ticket.assignees.join(', '));
  const change = (action: () => Promise<unknown>) => perform(async () => { await action(); await reload(); });
  const active = runs?.find((run) => run.outcome === 'läuft' && (run.feature.number === ticket.number || run.stories.some((story) => story.number === ticket.number)));

  return (
    <Dialog title={`${ticket.type ?? 'Ticket'} #${ticket.number}`} onClose={onClose}>
      {error && <p className="error" role="alert">{error}</p>}
      {editing ? (
        <ContentForm
          initial={ticket}
          busy={busy}
          warning={active ? 'Zu diesem Ticket läuft ein Run. Speichern macht ihn ungültig.' : null}
          onCancel={() => setEditing(false)}
          onSave={async (content) => { if (await change(() => api.changeTicket(ticket.number, { kind: 'content', ...content }))) setEditing(false); }}
        />
      ) : (
        <>
          <h3 className="headline">{ticket.title}</h3>
          <div className="fields">
            <label>Status
              <select value={ticket.status ?? ''} disabled={busy || ticket.permissions.statuses.length === 0} onChange={(event) => void change(() => api.changeTicket(ticket.number, { kind: 'status', status: event.target.value }))}>
                {ticket.status === null && <option value="">Ohne Status</option>}
                {[...(ticket.status ? [ticket.status] : []), ...ticket.permissions.statuses].map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <label>Sprint
              <select value={ticket.sprint ?? ''} disabled={busy || !overview?.sprints.length} onChange={(event) => void change(() => api.changeTicket(ticket.number, { kind: 'sprint', sprint: event.target.value || null }))}>
                <option value="">Ohne Sprint</option>
                {overview?.sprints.map((sprint) => <option key={sprint}>{sprint}</option>)}
              </select>
            </label>
            <form onSubmit={(event) => { event.preventDefault(); void change(() => api.changeTicket(ticket.number, { kind: 'assignees', assignees: assignees.split(/[\s,]+/).filter(Boolean) })); }}>
              <label>Zuständig<input value={assignees} placeholder="GitHub-Namen" onChange={(event) => setAssignees(event.target.value)} /></label>
              <button type="submit" disabled={busy || assignees === ticket.assignees.join(', ')}>Zuweisen</button>
            </form>
          </div>
          {ticket.missing.length > 0 && ticket.open && <div className="hint"><strong>Für „Ready“ fehlt noch:</strong><ul>{ticket.missing.map((text) => <li key={text}>{text}</li>)}</ul></div>}
          {ticket.locked && ticket.open && <p className="hint">{ticket.permissions.editContent ? 'Der Inhalt ist gesperrt. Du darfst ihn trotzdem ändern.' : 'Der Inhalt ist gesperrt. Ändern dürfen ihn nur Product Owner und Architecture Lead.'}</p>}
          {ticket.type === 'Feature' && <FeaturePanel ticket={ticket} running={active?.id ?? null} onOpen={onOpen} onStarted={onClose} />}
          <Refinement ticket={ticket} running={active !== undefined} />
          <div className="prose"><Markdown remarkPlugins={[remarkGfm]}>{ticket.body || '_Keine Beschreibung_'}</Markdown></div>
          <footer>
            <button type="button" disabled={busy || !ticket.permissions.editContent} onClick={() => setEditing(true)}>Bearbeiten</button>
            <a className="button" href={ticket.url} target="_blank" rel="noreferrer">In GitHub öffnen</a>
            {ticket.permissions.markObsolete && <Obsolete busy={busy} onConfirm={async (copy) => {
              const done = await change(async () => {
                const { replacement } = await api.obsolete(ticket.number, copy);
                if (replacement) { await reload(); onOpen(replacement.number); }
              });
              if (done && !copy) onClose();
            }} />}
          </footer>
        </>
      )}
    </Dialog>
  );
}

/** Startet den Auftrag ausdrücklich: Danach ändert die KI Tickets ohne Einzelbestätigung. */
function Refinement({ ticket, running }: { ticket: TicketView; running: boolean }) {
  const { overview, conversations } = useShared();
  const [asking, setAsking] = useState(false);
  const family = familyOf(ticket);
  const current = conversations?.find((entry) => {
    const { topic } = entry;
    const other = topic.kind === 'refinement' && overview?.tickets.find((candidate) => candidate.number === topic.ticket);
    return entry.status !== 'beendet' && other && familyOf(other) === family;
  });
  if (current) return window.location.hash === `#/gespraeche/${current.id}` ? null : <p><a className="button" href={`#/gespraeche/${current.id}`}>Laufendes Refinement ansehen</a></p>;
  if (running || refinementProblem(ticket) !== null) return null;
  if (!asking) return <p><button type="button" onClick={() => setAsking(true)}>Mit KI refinen …</button></p>;
  const feature = overview?.tickets.find((entry) => entry.number === family && entry.type === 'Feature');
  return (
    <section className="panel" aria-label="Refinement">
      <h3>Mit KI refinen</h3>
      <StartConversation topic={{ kind: 'refinement', ticket: ticket.number }} label="Auftrag" initial={ticket.type === 'Feature' ? 'Refine dieses Feature mit seinen Stories.' : 'Refine dieses Ticket.'} action="Refinement starten">
        <p className="small">Die KI ändert dabei ohne weitere Rückfrage {ticket.type === 'Feature' ? `#${ticket.number} und seine Stories` : `#${ticket.number}`}{feature && refinementProblem(feature) === null ? ` und legt neue Stories unter #${feature.number} an` : ''}. Bis du das Refinement beendest, startet das Feature nicht.</p>
      </StartConversation>
    </section>
  );
}

function Obsolete({ busy, onConfirm }: { busy: boolean; onConfirm(copy: boolean): void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" disabled={busy} onClick={() => setAsking(true)}>Obsolet …</button>;
  return (
    <span className="confirm" role="group" aria-label="Als obsolet schließen">
      <button type="button" disabled={busy} onClick={() => onConfirm(false)}>Schließen</button>
      <button type="button" disabled={busy} onClick={() => onConfirm(true)}>Schließen und als neues Ticket kopieren</button>
      <button type="button" onClick={() => setAsking(false)}>Abbrechen</button>
    </span>
  );
}

const PLANNING_LABEL: Record<PlanningMode, string> = {
  'mit-review': 'Mit Plan und Planreview', 'ohne-review': 'Mit Plan, ohne Planreview', ohne: 'Ohne Plan und Planreview',
};

function FeaturePanel({ ticket, running, onOpen, onStarted }: { ticket: TicketView; running: string | null; onOpen(number: number): void; onStarted(): void }) {
  const { overview, reload } = useShared();
  const { busy, error, perform } = useAction();
  const [chosen, setChosen] = useState<PlanningMode | null>(null);
  const planning = chosen ?? overview?.planning ?? 'mit-review';
  const children = overview?.tickets.filter((entry) => entry.parent === ticket.number && (entry.open || entry.status === 'Done')) ?? [];
  const ready = children.filter((entry) => entry.open && entry.type === 'User Story' && (entry.status === 'Ready' || entry.status === 'Doing') && entry.missing.length === 0);
  const startable = ticket.open && (ticket.status === 'Ready' || ticket.status === 'Doing');
  const blockers = [
    ...(overview?.runtime.problem ? [overview.runtime.problem] : []),
    ...(overview?.checkout.problems ?? []),
    ...(ready.length === 0 ? ['Keine Story ist startbereit.'] : []),
  ];

  return (
    <section className="panel" aria-label="Umsetzung">
      <h3>Stories</h3>
      {children.length ? (
        <ul className="stories">{children.map((entry) => (
          <li key={entry.number}><button type="button" className="link" onClick={() => onOpen(entry.number)}>#{entry.number} {entry.title.replace(/^\[Story\]\s*/i, '')}</button> <span className="pill">{entry.status ?? 'Ohne Status'}</span></li>
        ))}</ul>
      ) : <p className="empty">Noch keine Stories verknüpft</p>}
      {running ? <p><a className="button primary" href={`#/laeufe/${running}`}>Laufenden Run ansehen</a></p> : startable && (
        <>
          <div className="fields">
            <label>Planung
              <select value={planning} disabled={busy} onChange={(event) => setChosen(event.target.value as PlanningMode)}>
                {PLANNING_MODES.map((mode) => <option key={mode} value={mode}>{PLANNING_LABEL[mode]}</option>)}
              </select>
            </label>
          </div>
          {planning === 'ohne' && <p className="small">Der Implementierungsagent beginnt direkt mit den Tests und stellt dir dort offene fachliche Fragen.</p>}
          <button type="button" className="primary" disabled={busy || blockers.length > 0} onClick={() => void perform(async () => {
            const run = await api.startFeature(ticket.number, planning);
            onStarted();
            window.location.hash = `#/laeufe/${run.id}`;
          })}>{busy ? 'Wird gestartet …' : 'Feature lokal starten'}</button>
          {blockers.length > 0
            ? <ul className="small">{blockers.map((text) => <li key={text}>{text}</li>)}</ul>
            : <p className="small">Startet {ready.map((entry) => `#${entry.number}`).join(', ')} mit {overview?.runtime.name} auf {overview?.checkout.commit.slice(0, 8)} und setzt sie auf „Doing“.</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {(ticket.status === 'In Review' || ticket.status === 'Doing') && !running && <PullRequestPanel feature={ticket.number} onCompleted={reload} />}
    </section>
  );
}

function ContentForm({ initial, busy, warning, onSave, onCancel }: { initial: { title: string; body: string }; busy: boolean; warning: string | null; onSave(content: { title: string; body: string }): void; onCancel(): void }) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onSave({ title, body }); }}>
      {warning && <p className="hint">{warning}</p>}
      <label>Titel<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>Beschreibung<textarea rows={18} value={body} onChange={(event) => setBody(event.target.value)} /></label>
      <footer><button type="submit" className="primary" disabled={busy}>Speichern</button><button type="button" onClick={onCancel}>Abbrechen</button></footer>
    </form>
  );
}

/** Dieselben Abschnitte wie die Formulare unter .github/ISSUE_TEMPLATE. */
const TEMPLATES: Record<IssueType, string> = {
  Feature: '### Gemeinsamer Nutzen\n\n\n\n### Verknüpfte systems42-Anforderungen\n\n- FR-',
  'User Story': '### Persona / Rolle\n\n\n\n### User Story\n\nAls \nmöchte ich \ndamit \n\n### Verknüpfte systems42-Anforderungen\n\n- FR-\n\n### Akzeptanzkriterien (Gherkin)\n\nScenario: \n  Given \n  When \n  Then \n\n### Abuse Story 1\n\n\n\n### Abuse Story 2\n\n\n\n### Threat Model\n\n',
  Bug: '### Beobachtetes Verhalten\n\n\n\n### Erwartetes Verhalten\n\n\n\n### Reproduktionsschritte\n\n1. ',
  Chore: '### Aufgabe\n\n\n\n### Begründung\n\n',
};

export function NewTicket({ onClose }: { onClose(): void }) {
  const { overview, reload } = useShared();
  const { busy, error, perform } = useAction();
  const [type, setType] = useState<IssueType>('User Story');
  const [title, setTitle] = useState('');
  const [parent, setParent] = useState('');
  const [body, setBody] = useState(TEMPLATES['User Story']);
  const features = overview?.tickets.filter((ticket) => ticket.type === 'Feature' && ticket.open) ?? [];
  return (
    <Dialog title="Neues Ticket" onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void perform(async () => {
          await api.createTicket({ type, title, body, parent: type !== 'Feature' && parent ? Number(parent) : null });
          await reload();
        }).then((done) => done && onClose());
      }}>
        <div className="fields">
          <label>Typ
            <select value={type} onChange={(event) => {
              const next = event.target.value as IssueType;
              if (body === TEMPLATES[type]) setBody(TEMPLATES[next]);
              setType(next);
            }}>{ISSUE_TYPES.map((entry) => <option key={entry}>{entry}</option>)}</select>
          </label>
          {type !== 'Feature' && (
            <label>Feature
              <select value={parent} onChange={(event) => setParent(event.target.value)}>
                <option value="">Ohne Feature</option>
                {features.map((feature) => <option key={feature.number} value={feature.number}>#{feature.number} {feature.title}</option>)}
              </select>
            </label>
          )}
        </div>
        <label>Titel<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Beschreibung<textarea rows={16} value={body} onChange={(event) => setBody(event.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <footer><button type="submit" className="primary" disabled={busy}>{busy ? 'Wird angelegt …' : 'Anlegen'}</button></footer>
      </form>
    </Dialog>
  );
}
