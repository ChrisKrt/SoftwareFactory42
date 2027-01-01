import { useState } from 'react';
import { STATUSES, inInbox } from '@factory/workflow/model';
import type { TicketView } from '../../server/factory.ts';
import { t } from './i18n.ts';
import { useShared } from './api.ts';
import { NewTicket } from './ticket.tsx';
import { Icon, IconButton, TypeIcon, plainTitle } from './ui.tsx';
import { useWorkbench } from './workbench.tsx';

type View = 'Kanban' | 'Liste' | 'Sprint';

export function Board() {
  const { overview, runs, error } = useShared();
  const [view, setView] = useState<View>('Kanban');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  if (!overview) return error ? null : <p className="empty">{t('Backlog wird geladen …', 'Loading backlog …')}</p>;

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = overview.tickets.filter((ticket) => !inInbox(ticket) && words.every((word) => `#${ticket.number} ${ticket.title} ${ticket.type ?? ''} ${ticket.assignees.join(' ')}`.toLowerCase().includes(word)));
  const open = visible.filter((ticket) => ticket.open);
  const problems = [...overview.notices, ...(overview.runtime.problem ? [`${t('Features lassen sich nicht starten.', 'Features cannot be started.')} ${overview.runtime.problem}`] : []), ...overview.checkout.problems];
  const card = (entry: TicketView, showStatus = false) => <Card key={entry.number} ticket={entry} showStatus={showStatus} running={runs?.some((run) => run.outcome === 'läuft' && run.feature.number === entry.number) ?? false} />;

  return (
    <div className="page wide">
      <div className="bar">
        <h1>Backlog</h1>
        <div className="segments" role="group" aria-label={t('Ansicht', 'View')}>
          {(['Kanban', 'Liste', 'Sprint'] as const).map((entry) => <button key={entry} type="button" aria-pressed={view === entry} onClick={() => setView(entry)}>{entry === 'Liste' ? t('Liste', 'List') : entry}</button>)}
        </div>
        <input type="search" aria-label={t('Tickets filtern', 'Filter tickets')} placeholder={t('Filtern', 'Filter')} value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="button" className="primary" onClick={() => setCreating(true)}><Icon name="add" /> {t('Neues Ticket', 'New ticket')}</button>
      </div>
      {problems.length > 0 && <ul className="notices">{problems.map((text) => <li key={text}>{text}</li>)}</ul>}

      {view === 'Kanban' && (
        <div className="kanban">
          {STATUSES.map((status) => {
            // Abgelehntes aus der Inbox hat keinen Typ. GitHub setzt es beim Schließen trotzdem auf „Done“.
            const entries = visible.filter((entry) => entry.status === status && (entry.open || (status === 'Done' && entry.type !== null)));
            return (
              <section key={status} data-status={status} aria-label={status}>
                <h2>{status} <span>{entries.length}</span></h2>
                {entries.length ? <ul>{entries.map((entry) => <li key={entry.number}>{card(entry)}</li>)}</ul> : <p className="empty">{t('Keine Tickets', 'No tickets')}</p>}
              </section>
            );
          })}
        </div>
      )}
      {view === 'Liste' && <FeatureList tickets={open} render={(entry) => card(entry, true)} />}
      {view === 'Sprint' && (
        <div className="sprints">
          {[...overview.sprints, null].map((sprint) => {
            const entries = visible.filter((entry) => entry.sprint === sprint && (entry.open || sprint !== null));
            return (
              <section key={sprint ?? 'ohne'}>
                <h2>{sprint ?? t('Ohne Sprint', 'No sprint')} <span>{entries.filter((entry) => entry.status === 'Done').length} {t('von', 'of')} {entries.length} {t('fertig', 'done')}</span></h2>
                {entries.length ? <ul>{entries.map((entry) => <li key={entry.number}>{card(entry, true)}</li>)}</ul> : <p className="empty">{t('Keine Tickets', 'No tickets')}</p>}
              </section>
            );
          })}
        </div>
      )}

      {creating && <NewTicket onClose={() => setCreating(false)} />}
    </div>
  );
}

/** Stories stehen unter ihrem Feature, auch wenn der Filter das Feature ausblendet. */
function FeatureList({ tickets, render }: { tickets: TicketView[]; render(ticket: TicketView): React.ReactNode }) {
  const shown = new Set(tickets.map((ticket) => ticket.number));
  const roots = tickets.filter((ticket) => ticket.parent === null || !shown.has(ticket.parent));
  if (roots.length === 0) return <p className="empty">{t('Keine offenen Tickets', 'No open tickets')}</p>;
  return (
    <ul className="features">
      {roots.map((root) => {
        const children = tickets.filter((ticket) => ticket.parent === root.number);
        return <li key={root.number}>{render(root)}{children.length > 0 && <ul>{children.map((child) => <li key={child.number}>{render(child)}</li>)}</ul>}</li>;
      })}
    </ul>
  );
}

export function Card({ ticket, running, showStatus }: { ticket: TicketView; running: boolean; showStatus: boolean }) {
  return (
    <a className="card" data-type={ticket.type ?? undefined} href={`#/tickets/${ticket.number}`}>
      <span className="meta"><TypeIcon type={ticket.type} />{ticket.type ?? t('Ohne Typ', 'No type')} #{ticket.number}{showStatus && ticket.status && <> · {ticket.status}</>}</span>
      <span className="title">{plainTitle(ticket.title)}</span>
      <span className="meta">
        {running && <b><Icon name="sync" spin /> {t('Run läuft', 'Run in progress')}</b>}
        {ticket.locked && ticket.open && <span><Icon name="lock" /> {t('gesperrt', 'locked')}</span>}
        {ticket.status === 'Backlog' && ticket.missing.length > 0 && <span>{t('noch zu refinen', 'needs refinement')}</span>}
        {ticket.assignees.length > 0 && <span>{ticket.assignees.join(', ')}</span>}
      </span>
    </a>
  );
}

/** Features mit ihren Stories in der Seitenleiste. */
export function BacklogTree() {
  const { overview } = useShared();
  const { path } = useWorkbench();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const tickets = overview?.tickets.filter((ticket) => ticket.open && !inInbox(ticket) && words.every((word) => `#${ticket.number} ${ticket.title}`.toLowerCase().includes(word))) ?? [];
  const shown = new Set(tickets.map((ticket) => ticket.number));
  const row = (ticket: TicketView) => (
    <a className="row" href={`#/tickets/${ticket.number}`} aria-current={path === `tickets/${ticket.number}` ? 'page' : undefined} title={`${ticket.type ?? 'Ticket'} #${ticket.number}, ${ticket.status ?? t('ohne Status', 'no status')}`}>
      <TypeIcon type={ticket.type} /><span className="row-id">#{ticket.number}</span><span className="row-text">{plainTitle(ticket.title)}</span><span className="dot" data-status={ticket.status ?? undefined}><span className="sr">{ticket.status ?? t('ohne Status', 'no status')}</span></span>
    </a>
  );
  return (
    <>
      <div className="side-search"><input type="search" aria-label={t('Tickets in der Seitenleiste filtern', 'Filter tickets in the side bar')} placeholder={t('Filtern', 'Filter')} value={query} onChange={(event) => setQuery(event.target.value)} /><IconButton icon="add" label={t('Ticket anlegen', 'Create ticket')} onClick={() => setCreating(true)} /></div>
      <nav aria-label="Tickets" className="tree">
        <a className="row" href="#/backlog" aria-current={path === 'backlog' ? 'page' : undefined}><Icon name="project" /><span className="row-text">Board</span></a>
        {tickets.filter((ticket) => ticket.parent === null || !shown.has(ticket.parent)).map((root) => {
          const children = tickets.filter((ticket) => ticket.parent === root.number);
          return <div key={root.number}>{row(root)}{children.length > 0 && <ul className="nested">{children.map((child) => <li key={child.number}>{row(child)}</li>)}</ul>}</div>;
        })}
      </nav>
      {creating && <NewTicket onClose={() => setCreating(false)} />}
    </>
  );
}
