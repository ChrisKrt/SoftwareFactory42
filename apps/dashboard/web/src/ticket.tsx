import { useEffect, useRef, useState } from 'react';
import { ISSUE_TYPES, PLANNING_MODES, inInbox } from '@factory/workflow/model';
import type { IssueType, PlanningMode } from '@factory/workflow/model';
import type { TicketView } from '../../server/factory.ts';
import { refinementProblem } from '@factory/workflow/refinement';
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
  const undecided = inInbox(ticket);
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
          {undecided ? <Decision ticket={ticket} busy={busy} change={change} /> : <div className="fields">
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
          </div>}
          {ticket.missing.length > 0 && ticket.open && !undecided && <div className="hint"><strong>{t('Für „Ready“ fehlt noch:', 'Still missing for “Ready”:')}</strong><ul>{ticket.missing.map((text) => <li key={text}>{text}</li>)}</ul></div>}
          {ticket.locked && ticket.open && <p className="hint">{ticket.permissions.editContent ? t('Der Inhalt ist gesperrt. Du darfst ihn trotzdem ändern.', 'The content is locked. You may still change it.') : t('Der Inhalt ist gesperrt. Ändern dürfen ihn nur Product Owner und Architecture Lead.', 'The content is locked. Only the product owner and architecture lead may change it.')}</p>}
          {ticket.type === 'Feature' && !undecided && <FeaturePanel ticket={ticket} running={active?.id ?? null} />}
          {(ticket.type === 'Bug' || ticket.type === 'Chore') && !undecided && <SinglePanel ticket={ticket} running={active?.id ?? null} />}
          {ticket.open && <AskAgent ticket={ticket} />}
          <Body ticket={ticket} />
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

/** Ein Ticket der Inbox wird Arbeit im Backlog oder mit Begründung geschlossen. */
function Decision({ ticket, busy, change }: { ticket: TicketView; busy: boolean; change(action: () => Promise<unknown>): Promise<boolean> }) {
  const [type, setType] = useState<IssueType | ''>(ticket.type ?? '');
  const [parent, setParent] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  return (
    <section className="panel" aria-label={t('Entscheidung', 'Decision')}>
      <h2>{t('In der Inbox: Was wird daraus?', 'In the inbox: what becomes of it?')}</h2>
      {reason === null ? (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void change(() => api.acceptTicket(ticket.number, type, parent && type !== 'Feature' ? Number(parent) : null)); }}>
          <div className="fields">
            <label>{t('Typ', 'Type')}
              <select required value={type} disabled={busy || ticket.type !== null} onChange={(event) => setType(event.target.value as IssueType)}>
                <option value="" disabled>{t('Typ wählen', 'Choose a type')}</option>
                {ISSUE_TYPES.map((entry) => <option key={entry}>{entry}</option>)}
              </select>
            </label>
            {type !== '' && type !== 'Feature' && ticket.parent === null && <ParentSelect value={parent} onChange={setParent} />}
          </div>
          <footer><button type="submit" className="primary" disabled={busy || !type}>{t('Ins Backlog übernehmen', 'Move to backlog')}</button><button type="button" disabled={busy} onClick={() => setReason('')}>{t('Ablehnen …', 'Reject …')}</button></footer>
        </form>
      ) : (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void change(() => api.rejectTicket(ticket.number, reason)); }}>
          <label>{t('Begründung', 'Reason')}<textarea autoFocus required rows={4} maxLength={4000} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <p className="small">{t('Die Begründung steht danach als Kommentar am Ticket in GitHub.', 'The reason is then added to the ticket on GitHub as a comment.')}</p>
          <footer><button type="submit" className="primary" disabled={busy || !reason.trim()}>{t('Mit Begründung ablehnen', 'Reject with reason')}</button><button type="button" disabled={busy} onClick={() => setReason(null)}>{t('Abbrechen', 'Cancel')}</button></footer>
        </form>
      )}
    </section>
  );
}

function ParentSelect({ value, onChange }: { value: string; onChange(value: string): void }) {
  const { overview } = useShared();
  const features = overview?.tickets.filter((ticket) => ticket.type === 'Feature' && ticket.open) ?? [];
  return (
    <label>Feature
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{t('Ohne Feature', 'No feature')}</option>
        {features.map((feature) => <option key={feature.number} value={feature.number}>#{feature.number} {feature.title}</option>)}
      </select>
    </label>
  );
}

/** Gibt dem Agenten der Ansicht seinen üblichen Auftrag. Er schlägt nur vor. */
function AskAgent({ ticket }: { ticket: TicketView }) {
  const { ask, blocked } = useChat();
  if (!inInbox(ticket) && refinementProblem(ticket) !== null) return null;
  const [label, text] = inInbox(ticket) ? [t('Einordnen lassen', 'Suggest a category'), t('Ordne dieses Ticket ein.', 'Sort this ticket.')]
    : [t('Ausarbeiten lassen', 'Refine with AI'), ticket.type === 'Feature' ? t('Arbeite dieses Feature mit seinen Stories aus.', 'Refine this feature and its stories.') : t('Arbeite dieses Ticket aus.', 'Refine this ticket.')];
  return <p><button type="button" disabled={blocked} onClick={() => ask(text)}><Icon name="sparkle" /> {label}</button></p>;
}

/** Text des Tickets. Eine Markierung geht mit ihrem Abschnitt in den Chat. */
function Body({ ticket }: { ticket: TicketView }) {
  const { selectTicket } = useWorkbench();
  const box = useRef<HTMLDivElement>(null);
  const { number, body } = ticket;
  useEffect(() => {
    const marked = new Highlight();
    CSS.highlights.set('kontext', marked);
    const update = () => {
      const selection = document.getSelection();
      const element = box.current;
      // Wer ins Eingabefeld klickt, behält die Markierung.
      if (!element || !selection?.rangeCount || !element.contains(selection.anchorNode)) return;
      marked.clear();
      const range = selection.getRangeAt(0);
      const text = range.toString().trim().slice(0, 4000);
      if (!text) { selectTicket(null); return; }
      marked.add(range.cloneRange());
      const before = [...element.querySelectorAll('h3')].filter((heading) => heading.contains(range.startContainer) || (heading.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
      selectTicket({ number, section: before.at(-1)?.textContent.trim() || null, text });
    };
    document.addEventListener('selectionchange', update);
    return () => { document.removeEventListener('selectionchange', update); CSS.highlights.delete('kontext'); selectTicket(null); };
  }, [number, body, selectTicket]);
  return <div ref={box}><Markdown text={body || t('_Keine Beschreibung_', '_No description_')} /></div>;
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

/** Planung und Modell für den nächsten Run. */
function RunFields({ planning, busy, onPlanning }: { planning: PlanningMode; busy: boolean; onPlanning(mode: PlanningMode): void }) {
  return (
    <>
      <div className="fields">
        <label>{t('Planung', 'Planning')}
          <select value={planning} disabled={busy} onChange={(event) => onPlanning(event.target.value as PlanningMode)}>
            {PLANNING_MODES.map((mode) => <option key={mode} value={mode}>{PLANNING_LABEL[mode]}</option>)}
          </select>
        </label>
        <label>{t('Modell', 'Model')}<ModelSelect use="lauf" disabled={busy} /></label>
      </div>
      {planning === 'ohne' && <p className="small">{t('Der Implementierungsagent beginnt direkt mit den Tests und stellt dir dort offene fachliche Fragen.', 'The implementation agent starts with the tests right away and asks you open functional questions there.')}</p>}
    </>
  );
}

/** Start für ein Ticket ohne eigenes Feature. */
function SinglePanel({ ticket, running }: { ticket: TicketView; running: string | null }) {
  const { overview } = useShared();
  const { busy, error, perform } = useAction();
  const [chosen, setChosen] = useState<PlanningMode | null>(null);
  const planning = chosen ?? overview?.planning ?? 'mit-review';
  const chore = ticket.type === 'Chore';
  const startable = ticket.open && (ticket.status === 'Ready' || ticket.status === 'Doing');
  const blockers = [
    ...(overview?.runtime.problem ? [overview.runtime.problem] : []),
    ...(overview?.checkout.problems ?? []),
    ...ticket.missing,
  ];

  return (
    <section className="panel" aria-label={t('Umsetzung', 'Implementation')}>
      <h2>{t('Umsetzung', 'Implementation')}</h2>
      {running ? <p><a className="button primary" href={`#/laeufe/${running}`}>{t('Laufenden Run ansehen', 'View current run')}</a></p> : startable ? (
        <>
          <RunFields planning={planning} busy={busy} onPlanning={setChosen} />
          <button type="button" className="primary" disabled={busy || blockers.length > 0} onClick={() => void perform(async () => {
            open(`laeufe/${(await (chore ? api.startChore : api.startBug)(ticket.number, planning)).id}`);
          })}><Icon name="play" /> {busy ? t('Wird gestartet …', 'Starting …') : chore ? t('Chore lokal erledigen', 'Do chore locally') : t('Bug lokal beheben', 'Fix bug locally')}</button>
          {blockers.length > 0
            ? <ul className="small">{blockers.map((text) => <li key={text}>{text}</li>)}</ul>
            : <p className="small">{t('Startet mit', 'Starts with')} {overview?.runtime.name} {t('auf', 'on')} {overview?.checkout.commit.slice(0, 8)} {t('und setzt das Ticket auf „Doing“.', 'and sets the ticket to “Doing”.')}</p>}
        </>
      ) : ticket.open && ticket.status !== 'In Review' && <p className="empty">{t('Der Start geht aus „Ready“.', 'A run starts from “Ready”.')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {(ticket.status === 'In Review' || ticket.status === 'Doing') && !running && <PullRequestPanel feature={ticket.number} />}
    </section>
  );
}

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
          <RunFields planning={planning} busy={busy} onPlanning={setChosen} />
          <button type="button" className="primary" disabled={busy || blockers.length > 0} onClick={() => void perform(async () => {
            open(`laeufe/${(await api.startFeature(ticket.number, planning)).id}`);
          })}><Icon name="play" /> {busy ? t('Wird gestartet …', 'Starting …') : t('Feature lokal starten', 'Start feature locally')}</button>
          {blockers.length > 0
            ? <ul className="small">{blockers.map((text) => <li key={text}>{text}</li>)}</ul>
            : <p className="small">{t('Startet', 'Starts')} {ready.map((entry) => `#${entry.number}`).join(', ')} {t('mit', 'with')} {overview?.runtime.name} {t('auf', 'on')} {overview?.checkout.commit.slice(0, 8)} {t('und setzt sie auf „Doing“.', 'and sets them to “Doing”.')}</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {(ticket.status === 'In Review' || ticket.status === 'Doing') && !running && <PullRequestPanel feature={ticket.number} />}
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
  Feature: '### Gemeinsamer Nutzen\n\n\n\n### Verknüpfte Anforderungen der Spezifikation\n\n- FR-',
  'User Story': '### Persona / Rolle\n\n\n\n### User Story\n\nAls \nmöchte ich \ndamit \n\n### Verknüpfte Anforderungen der Spezifikation\n\n- FR-\n\n### Akzeptanzkriterien (Gherkin)\n\nScenario: \n  Given \n  When \n  Then \n\n### Abuse Story 1\n\n\n\n### Abuse Story 2\n\n\n\n### Threat Model\n\n',
  Bug: '### Beobachtetes Verhalten\n\n\n\n### Erwartetes Verhalten\n\n\n\n### Verletzt: User Story oder Qualitätsanforderung\n\n- \n\n### Reproduktionsschritte\n\n1. ',
  Chore: '### Zweck\n\n\n\n### Umfang und Abgrenzung\n\n\n\n### Automatisierte Verifikation\n\n- Check/Command: \n- Erwartetes Ergebnis: ',
};

/** `inbox` beginnt ohne Typ: Was daraus wird, entscheidet sich später. */
export function NewTicket({ inbox = false, onClose }: { inbox?: boolean; onClose(): void }) {
  const { reload } = useShared();
  const { busy, error, perform } = useAction();
  const [type, setType] = useState<IssueType | ''>(inbox ? '' : 'User Story');
  const [title, setTitle] = useState('');
  const [parent, setParent] = useState('');
  const [body, setBody] = useState(inbox ? '' : TEMPLATES['User Story']);
  const templateOf = (entry: IssueType | '') => (entry ? TEMPLATES[entry] : '');
  return (
    <Dialog title={t('Neues Ticket', 'New ticket')} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void perform(async () => {
          await api.createTicket({ type: type || null, title, body, parent: type && type !== 'Feature' && parent ? Number(parent) : null });
          await reload();
        }).then((done) => done && onClose());
      }}>
        <div className="fields">
          <label>{t('Typ', 'Type')}
            <select value={type} onChange={(event) => {
              const next = event.target.value as IssueType | '';
              if (body === templateOf(type)) setBody(templateOf(next));
              setType(next);
            }}><option value="">{t('Noch offen (Inbox)', 'Undecided (inbox)')}</option>{ISSUE_TYPES.map((entry) => <option key={entry}>{entry}</option>)}</select>
          </label>
          {type !== '' && type !== 'Feature' && <ParentSelect value={parent} onChange={setParent} />}
        </div>
        <label>{t('Titel', 'Title')}<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>{t('Beschreibung', 'Description')}<textarea rows={16} value={body} onChange={(event) => setBody(event.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <footer><button type="submit" className="primary" disabled={busy}>{busy ? t('Wird angelegt …', 'Creating …') : t('Anlegen', 'Create')}</button></footer>
      </form>
    </Dialog>
  );
}
