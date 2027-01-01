import { useState } from 'react';
import { ISSUE_TYPES, PLANNING_MODES } from '@factory/workflow/model';
import type { IssueType, PlanningMode } from '@factory/workflow/model';
import type { TicketView } from '../../server/factory.ts';
import { familyOf, refinementProblem } from '@factory/workflow/refinement';
import { t } from './i18n.ts';
import { api, useAction, useShared } from './api.ts';
import { useChat } from './chat-state.tsx';
import { Markdown } from './markdown.tsx';
import { ModelSelect } from './models.tsx';
import { PullRequestPanel } from './pull-request.tsx';
import { Dialog, Icon, TypeIcon, plainTitle } from './ui.tsx';
import { open, useWorkbench } from './workbench.tsx';

export function TicketPage({ number }: { number: number }) {
  const { overview, error } = useShared();
  const ticket = overview?.tickets.find((entry) => entry.number === number);
  if (!ticket) return error ? null : <p className="empty">{overview ? t(`Ticket #${number} gibt es nicht.`, `Ticket #${number} does not exist.`) : t('Ticket wird geladen …', 'Loading ticket …')}</p>;
  return <Ticket key={number} ticket={ticket} />;
}

function Ticket({ ticket }: { ticket: TicketView }) {
  const { overview, runs, reload } = useShared();
  const { pin } = useWorkbench();
  const { busy, error, perform } = useAction();
  const [editing, setEditing] = useState(false);
  const [assignees, setAssignees] = useState(ticket.assignees.join(', '));
  const change = (action: () => Promise<unknown>) => perform(async () => { await action(); await reload(); });
  const active = runs?.find((run) => run.outcome === 'läuft' && (run.feature.number === ticket.number || run.stories.some((story) => story.number === ticket.number)));

  return (
    <article className="page" aria-label={`${ticket.type ?? 'Ticket'} #${ticket.number}`}>
      <p className="kicker"><TypeIcon type={ticket.type} /> {ticket.type ?? 'Ticket'} #{ticket.number}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {editing ? (
        <ContentForm
          initial={ticket}
          busy={busy}
          warning={active ? t('Zu diesem Ticket läuft ein Run. Speichern macht ihn ungültig.', 'A run is in progress for this ticket. Saving invalidates it.') : null}
          onCancel={() => setEditing(false)}
          onSave={async (content) => { if (await change(() => api.changeTicket(ticket.number, { kind: 'content', ...content }))) setEditing(false); }}
        />
      ) : (
        <>
          <h1>{plainTitle(ticket.title)}</h1>
          <div className="fields">
            <label>Status
              <select value={ticket.status ?? ''} disabled={busy || ticket.permissions.statuses.length === 0} onChange={(event) => void change(() => api.changeTicket(ticket.number, { kind: 'status', status: event.target.value }))}>
                {ticket.status === null && <option value="">{t('Ohne Status', 'No status')}</option>}
                {[...(ticket.status ? [ticket.status] : []), ...ticket.permissions.statuses].map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <label>Sprint
              <select value={ticket.sprint ?? ''} disabled={busy || !overview?.sprints.length} onChange={(event) => void change(() => api.changeTicket(ticket.number, { kind: 'sprint', sprint: event.target.value || null }))}>
                <option value="">{t('Ohne Sprint', 'No sprint')}</option>
                {overview?.sprints.map((sprint) => <option key={sprint}>{sprint}</option>)}
              </select>
            </label>
            <form onSubmit={(event) => { event.preventDefault(); void change(() => api.changeTicket(ticket.number, { kind: 'assignees', assignees: assignees.split(/[\s,]+/).filter(Boolean) })); }}>
              <label>{t('Zuständig', 'Assignees')}<input value={assignees} placeholder={t('GitHub-Namen', 'GitHub names')} onChange={(event) => setAssignees(event.target.value)} /></label>
              <button type="submit" disabled={busy || assignees === ticket.assignees.join(', ')}>{t('Zuweisen', 'Assign')}</button>
            </form>
          </div>
          {ticket.missing.length > 0 && ticket.open && <div className="hint"><strong>{t('Für „Ready“ fehlt noch:', 'Still missing for “Ready”:')}</strong><ul>{ticket.missing.map((text) => <li key={text}>{text}</li>)}</ul></div>}
          {ticket.locked && ticket.open && <p className="hint">{ticket.permissions.editContent ? t('Der Inhalt ist gesperrt. Du darfst ihn trotzdem ändern.', 'The content is locked. You may still change it.') : t('Der Inhalt ist gesperrt. Ändern dürfen ihn nur Product Owner und Architecture Lead.', 'The content is locked. Only the product owner and architecture lead may change it.')}</p>}
          {ticket.type === 'Feature' && <FeaturePanel ticket={ticket} running={active?.id ?? null} />}
          <Refinement ticket={ticket} running={active !== undefined} />
          <Markdown text={ticket.body || t('_Keine Beschreibung_', '_No description_')} />
          <footer>
            <button type="button" disabled={busy || !ticket.permissions.editContent} onClick={() => { setEditing(true); pin(); }}><Icon name="edit" /> {t('Bearbeiten', 'Edit')}</button>
            <a className="button" href={ticket.url} target="_blank" rel="noreferrer"><Icon name="github" /> {t('In GitHub öffnen', 'Open on GitHub')}</a>
            {ticket.permissions.markObsolete && <Obsolete busy={busy} onConfirm={async (copy) => {
              await change(async () => {
                const { replacement } = await api.obsolete(ticket.number, copy);
                if (replacement) { await reload(); open(`tickets/${replacement.number}`); }
              });
            }} />}
          </footer>
        </>
      )}
    </article>
  );
}

/** Bereitet den Auftrag im Chat vor. Erst mit dem Absenden ändert die KI Tickets ohne Einzelbestätigung. */
function Refinement({ ticket, running }: { ticket: TicketView; running: boolean }) {
  const { overview, conversations } = useShared();
  const { show, prepareRefinement } = useChat();
  const current = conversations?.find(({ topic, status }) => {
    const other = topic.kind === 'refinement' && overview?.tickets.find((candidate) => candidate.number === topic.ticket);
    return status !== 'beendet' && other && familyOf(other) === familyOf(ticket);
  });
  if (current) return <p><button type="button" onClick={() => show(current.id)}><Icon name="comment-discussion" /> {t('Laufendes Refinement ansehen', 'View current refinement')}</button></p>;
  if (running || refinementProblem(ticket) !== null) return null;
  return <p><button type="button" onClick={() => prepareRefinement(ticket)}><Icon name="sparkle" /> {t('Mit KI refinen …', 'Refine with AI …')}</button></p>;
}

function Obsolete({ busy, onConfirm }: { busy: boolean; onConfirm(copy: boolean): void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" disabled={busy} onClick={() => setAsking(true)}>{t('Obsolet …', 'Obsolete …')}</button>;
  return (
    <span className="confirm" role="group" aria-label={t('Als obsolet schließen', 'Close as obsolete')}>
      <button type="button" disabled={busy} onClick={() => onConfirm(false)}>{t('Schließen', 'Close')}</button>
      <button type="button" disabled={busy} onClick={() => onConfirm(true)}>{t('Schließen und als neues Ticket kopieren', 'Close and copy as new ticket')}</button>
      <button type="button" onClick={() => setAsking(false)}>{t('Abbrechen', 'Cancel')}</button>
    </span>
  );
}

const PLANNING_LABEL: Record<PlanningMode, string> = {
  'mit-review': t('Mit Plan und Planreview', 'With plan and plan review'), 'ohne-review': t('Mit Plan, ohne Planreview', 'With plan, without plan review'), ohne: t('Ohne Plan und Planreview', 'Without plan and plan review'),
};

function FeaturePanel({ ticket, running }: { ticket: TicketView; running: string | null }) {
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
    ...(ready.length === 0 ? [t('Keine Story ist startbereit.', 'No story is ready to start.')] : []),
  ];

  return (
    <section className="panel" aria-label={t('Umsetzung', 'Implementation')}>
      <h2>Stories</h2>
      {children.length ? (
        <ul className="stories">{children.map((entry) => (
          <li key={entry.number}><a href={`#/tickets/${entry.number}`}>#{entry.number} {plainTitle(entry.title)}</a> <span className="pill">{entry.status ?? t('Ohne Status', 'No status')}</span></li>
        ))}</ul>
      ) : <p className="empty">{t('Noch keine Stories verknüpft', 'No stories linked yet')}</p>}
      {running ? <p><a className="button primary" href={`#/laeufe/${running}`}>{t('Laufenden Run ansehen', 'View current run')}</a></p> : startable && (
        <>
          <div className="fields">
            <label>{t('Planung', 'Planning')}
              <select value={planning} disabled={busy} onChange={(event) => setChosen(event.target.value as PlanningMode)}>
                {PLANNING_MODES.map((mode) => <option key={mode} value={mode}>{PLANNING_LABEL[mode]}</option>)}
              </select>
            </label>
            <label>{t('Modell', 'Model')}<ModelSelect use="lauf" disabled={busy} /></label>
          </div>
          {planning === 'ohne' && <p className="small">{t('Der Implementierungsagent beginnt direkt mit den Tests und stellt dir dort offene fachliche Fragen.', 'The implementation agent starts with the tests right away and asks you open functional questions there.')}</p>}
          <button type="button" className="primary" disabled={busy || blockers.length > 0} onClick={() => void perform(async () => {
            open(`laeufe/${(await api.startFeature(ticket.number, planning)).id}`);
          })}><Icon name="play" /> {busy ? t('Wird gestartet …', 'Starting …') : t('Feature lokal starten', 'Start feature locally')}</button>
          {blockers.length > 0
            ? <ul className="small">{blockers.map((text) => <li key={text}>{text}</li>)}</ul>
            : <p className="small">{t('Startet', 'Starts')} {ready.map((entry) => `#${entry.number}`).join(', ')} {t('mit', 'with')} {overview?.runtime.name} {t('auf', 'on')} {overview?.checkout.commit.slice(0, 8)} {t('und setzt sie auf „Doing“.', 'and sets them to “Doing”.')}</p>}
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
      <label>{t('Titel', 'Title')}<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>{t('Beschreibung', 'Description')}<textarea rows={18} value={body} onChange={(event) => setBody(event.target.value)} /></label>
      <footer><button type="submit" className="primary" disabled={busy}>{t('Speichern', 'Save')}</button><button type="button" onClick={onCancel}>{t('Abbrechen', 'Cancel')}</button></footer>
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
    <Dialog title={t('Neues Ticket', 'New ticket')} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void perform(async () => {
          await api.createTicket({ type, title, body, parent: type !== 'Feature' && parent ? Number(parent) : null });
          await reload();
        }).then((done) => done && onClose());
      }}>
        <div className="fields">
          <label>{t('Typ', 'Type')}
            <select value={type} onChange={(event) => {
              const next = event.target.value as IssueType;
              if (body === TEMPLATES[type]) setBody(TEMPLATES[next]);
              setType(next);
            }}>{ISSUE_TYPES.map((entry) => <option key={entry}>{entry}</option>)}</select>
          </label>
          {type !== 'Feature' && (
            <label>Feature
              <select value={parent} onChange={(event) => setParent(event.target.value)}>
                <option value="">{t('Ohne Feature', 'No feature')}</option>
                {features.map((feature) => <option key={feature.number} value={feature.number}>#{feature.number} {feature.title}</option>)}
              </select>
            </label>
          )}
        </div>
        <label>{t('Titel', 'Title')}<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>{t('Beschreibung', 'Description')}<textarea rows={16} value={body} onChange={(event) => setBody(event.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <footer><button type="submit" className="primary" disabled={busy}>{busy ? t('Wird angelegt …', 'Creating …') : t('Anlegen', 'Create')}</button></footer>
      </form>
    </Dialog>
  );
}
