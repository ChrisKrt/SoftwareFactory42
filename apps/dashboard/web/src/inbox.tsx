import { useState } from 'react';
import { inInbox } from '@factory/workflow/model';
import { CATEGORIES, isOutdated, latestSortings } from '@factory/workflow/proposals';
import type { TicketView } from '../../server/factory.ts';
import { t } from './i18n.ts';
import { useShared } from './api.ts';
import { Card } from './board.tsx';
import { useChat } from './chat-state.tsx';
import { ProposalCard, categoryLabel } from './proposals.tsx';
import { NewTicket } from './ticket.tsx';
import { Icon } from './ui.tsx';

/** Offene Tickets ohne Status. Erst die Entscheidung der Person bringt sie ins Backlog oder schließt sie. */
export function InboxPage() {
  const { overview, conversations, error } = useShared();
  const { ask, blocked } = useChat();
  const [creating, setCreating] = useState(false);
  if (!overview) return error ? null : <p className="empty">{t('Inbox wird geladen …', 'Loading inbox …')}</p>;
  const tickets = overview.tickets.filter(inInbox);
  const sortings = latestSortings(conversations ?? []);
  const busy = new Set(conversations?.filter((entry) => entry.status === 'antwortet').map((entry) => entry.id));
  const group = (category: string | null) => tickets.filter((ticket) => (sortings.get(ticket.number)?.sorting.category ?? null) === category);
  const list = (entries: readonly TicketView[]) => (
    <ul className="features sorted">{entries.map((ticket) => {
      const found = sortings.get(ticket.number);
      return (
        <li key={ticket.number}>
          <Card ticket={ticket} running={false} showStatus={false} />
          {found && <ProposalCard short conversation={found.conversation} proposal={found.sorting} disabled={busy.has(found.conversation)} outdated={isOutdated(found.sorting, ticket)} />}
        </li>
      );
    })}</ul>
  );
  const groups = [...CATEGORIES, null].map((category) => ({ category, entries: group(category) })).filter(({ entries }) => entries.length > 0);
  return (
    <div className="page">
      <div className="bar">
        <h1>Inbox</h1>
        {tickets.length > 0 && <button type="button" disabled={blocked} onClick={() => ask(t('Sortiere die Inbox vor.', 'Sort the inbox.'))}><Icon name="sparkle" /> {t('Inbox vorsortieren', 'Sort inbox')}</button>}
        <button type="button" className="primary" onClick={() => setCreating(true)}><Icon name="add" /> {t('Neues Ticket', 'New ticket')}</button>
      </div>
      <p className="lead">{t('Fragen, Ideen und Meldungen, über die noch niemand entschieden hat. Öffne ein Ticket, um es ins Backlog zu übernehmen oder mit Begründung abzulehnen.', 'Questions, ideas and reports nobody has decided on yet. Open a ticket to move it to the backlog or reject it with a reason.')}</p>
      {overview.notices.length > 0 && <ul className="notices">{overview.notices.map((text) => <li key={text}>{text}</li>)}</ul>}
      {!tickets.length ? <p className="empty">{t('Alles entschieden', 'Everything is decided')}</p> : groups.length === 1 && groups[0]!.category === null ? list(tickets) : groups.map(({ category, entries }) => {
        const label = category === null ? t('Ohne Vorschlag', 'No proposal') : categoryLabel(category);
        return <section key={label} className="inbox-group" aria-label={label}><h2>{label} ({entries.length})</h2>{list(entries)}</section>;
      })}
      {creating && <NewTicket inbox onClose={() => setCreating(false)} />}
    </div>
  );
}
