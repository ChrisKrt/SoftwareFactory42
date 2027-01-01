import { useState } from 'react';
import { STATUSES } from '@factory/workflow/model';
import type { TicketView } from '../../server/factory.ts';
import { useShared } from './api.ts';
import { NewTicket, TicketDialog } from './ticket.tsx';

type View = 'Kanban' | 'Liste' | 'Sprint';

export function Board() {
  const { overview, runs, error } = useShared();
  const [view, setView] = useState<View>('Kanban');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  if (!overview) return error ? null : <p className="empty">Backlog wird geladen …</p>;

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = overview.tickets.filter((ticket) => words.every((word) => `#${ticket.number} ${ticket.title} ${ticket.type ?? ''} ${ticket.assignees.join(' ')}`.toLowerCase().includes(word)));
  const open = visible.filter((ticket) => ticket.open);
  const ticket = overview.tickets.find((entry) => entry.number === selected);
  const problems = [...overview.notices, ...(overview.runtime.problem ? [`Features lassen sich nicht starten. ${overview.runtime.problem}`] : []), ...overview.checkout.problems];
  const card = (entry: TicketView, showStatus = false) => <Card key={entry.number} ticket={entry} showStatus={showStatus} running={runs?.some((run) => run.outcome === 'läuft' && run.feature.number === entry.number) ?? false} onOpen={() => setSelected(entry.number)} />;

  return (
    <>
      <div className="bar">
        <h1>Backlog</h1>
        <div className="segments" role="group" aria-label="Ansicht">
          {(['Kanban', 'Liste', 'Sprint'] as const).map((entry) => <button key={entry} type="button" aria-pressed={view === entry} onClick={() => setView(entry)}>{entry}</button>)}
        </div>
        <input type="search" aria-label="Tickets filtern" placeholder="Filtern" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="button" className="primary" onClick={() => setCreating(true)}>Neues Ticket</button>
      </div>
      {problems.length > 0 && <ul className="notices">{problems.map((text) => <li key={text}>{text}</li>)}</ul>}

      {view === 'Kanban' && (
        <div className="kanban">
          {[...(open.some((entry) => entry.status === null) ? [null] : []), ...STATUSES].map((status) => {
            const entries = visible.filter((entry) => entry.status === status && (entry.open || status === 'Done'));
            return (
              <section key={status ?? 'ohne'} aria-label={status ?? 'Ohne Status'}>
                <h2>{status ?? 'Ohne Status'} <span>{entries.length}</span></h2>
                {entries.length ? <ul>{entries.map((entry) => <li key={entry.number}>{card(entry)}</li>)}</ul> : <p className="empty">Keine Tickets</p>}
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
                <h2>{sprint ?? 'Ohne Sprint'} <span>{entries.filter((entry) => entry.status === 'Done').length} von {entries.length} fertig</span></h2>
                {entries.length ? <ul>{entries.map((entry) => <li key={entry.number}>{card(entry, true)}</li>)}</ul> : <p className="empty">Keine Tickets</p>}
              </section>
            );
          })}
        </div>
      )}

      {ticket && <TicketDialog key={ticket.number} ticket={ticket} onOpen={setSelected} onClose={() => setSelected(null)} />}
      {creating && <NewTicket onClose={() => setCreating(false)} />}
    </>
  );
}

/** Stories stehen unter ihrem Feature, auch wenn der Filter das Feature ausblendet. */
function FeatureList({ tickets, render }: { tickets: TicketView[]; render(ticket: TicketView): React.ReactNode }) {
  const shown = new Set(tickets.map((ticket) => ticket.number));
  const roots = tickets.filter((ticket) => ticket.parent === null || !shown.has(ticket.parent));
  if (roots.length === 0) return <p className="empty">Keine offenen Tickets</p>;
  return (
    <ul className="tree">
      {roots.map((root) => {
        const children = tickets.filter((ticket) => ticket.parent === root.number);
        return <li key={root.number}>{render(root)}{children.length > 0 && <ul>{children.map((child) => <li key={child.number}>{render(child)}</li>)}</ul>}</li>;
      })}
    </ul>
  );
}

function Card({ ticket, running, showStatus, onOpen }: { ticket: TicketView; running: boolean; showStatus: boolean; onOpen(): void }) {
  return (
    <button type="button" className="card" data-type={ticket.type ?? undefined} onClick={onOpen}>
      <span className="meta">{ticket.type ?? 'Ohne Typ'} #{ticket.number}{showStatus && ticket.status && <> · {ticket.status}</>}</span>
      <span className="title">{ticket.title.replace(/^\[(Feature|Story)\]\s*/i, '')}</span>
      <span className="meta">
        {running && <b>Run läuft</b>}
        {ticket.locked && ticket.open && <span>gesperrt</span>}
        {ticket.status === 'Backlog' && ticket.missing.length > 0 && <span>noch zu refinen</span>}
        {ticket.assignees.length > 0 && <span>{ticket.assignees.join(', ')}</span>}
      </span>
    </button>
  );
}
