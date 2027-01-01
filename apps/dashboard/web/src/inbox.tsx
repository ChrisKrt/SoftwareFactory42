import { useState } from 'react';
import { inInbox } from '@factory/workflow/model';
import { t } from './i18n.ts';
import { useShared } from './api.ts';
import { Card } from './board.tsx';
import { NewTicket } from './ticket.tsx';
import { Icon } from './ui.tsx';

/** Offene Tickets ohne Status. Erst die Entscheidung der Person bringt sie ins Backlog oder schließt sie. */
export function InboxPage() {
  const { overview, error } = useShared();
  const [creating, setCreating] = useState(false);
  if (!overview) return error ? null : <p className="empty">{t('Inbox wird geladen …', 'Loading inbox …')}</p>;
  const tickets = overview.tickets.filter(inInbox);
  return (
    <div className="page">
      <div className="bar">
        <h1>Inbox</h1>
        <button type="button" className="primary" onClick={() => setCreating(true)}><Icon name="add" /> {t('Neues Ticket', 'New ticket')}</button>
      </div>
      <p className="lead">{t('Fragen, Ideen und Meldungen, über die noch niemand entschieden hat. Öffne ein Ticket, um es ins Backlog zu übernehmen oder mit Begründung abzulehnen.', 'Questions, ideas and reports nobody has decided on yet. Open a ticket to move it to the backlog or reject it with a reason.')}</p>
      {overview.notices.length > 0 && <ul className="notices">{overview.notices.map((text) => <li key={text}>{text}</li>)}</ul>}
      {tickets.length ? <ul className="features">{tickets.map((ticket) => <li key={ticket.number}><Card ticket={ticket} running={false} showStatus={false} /></li>)}</ul> : <p className="empty">{t('Alles entschieden', 'Everything is decided')}</p>}
      {creating && <NewTicket inbox onClose={() => setCreating(false)} />}
    </div>
  );
}
