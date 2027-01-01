import { useEffect, useRef, useState } from 'react';
import { t } from './i18n.ts';
import { useShared } from './api.ts';
import { pullIcon } from './pull-requests.tsx';
import { Icon, TYPE_ICON, plainTitle } from './ui.tsx';
import { open } from './workbench.tsx';

/** Schnellzugriff wie in VS Code: Seiten, Tickets, Pull Requests und Läufe nach Namen öffnen. */
export function QuickOpen({ onClose }: { onClose(): void }) {
  const { pages, overview, runs, pulls } = useShared();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current!.open) dialog.current!.showModal(); }, []);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const entries = [
    { path: 'inbox', icon: 'inbox', label: 'Inbox', detail: t('Offene Entscheidungen', 'Undecided tickets') },
    { path: 'backlog', icon: 'project', label: 'Board', detail: 'Backlog' },
    ...(overview?.tickets ?? []).map((ticket) => ({ path: `tickets/${ticket.number}`, icon: TYPE_ICON[ticket.type ?? ''] ?? 'issues', label: `#${ticket.number} ${plainTitle(ticket.title)}`, detail: ticket.type ?? 'Ticket' })),
    ...(pulls ?? []).map((pull) => ({ path: `pull-requests/${pull.number}`, icon: pullIcon(pull), label: `PR #${pull.number} ${pull.title}`, detail: 'Pull Request' })),
    ...(pages ?? []).map((page) => ({ path: `spezifikation/${page.id}`, icon: 'markdown', label: `${page.id} ${page.title}`, detail: t('Spezifikation', 'Specification') })),
    ...(runs ?? []).map((run) => ({ path: `laeufe/${run.id}`, icon: 'play', label: `#${run.feature.number} ${plainTitle(run.feature.title)}`, detail: 'Run' })),
  ].filter((entry) => words.every((word) => `${entry.label} ${entry.detail}`.toLowerCase().includes(word))).slice(0, 12);
  const chosen = Math.min(cursor, entries.length - 1);
  const go = (index: number) => { const entry = entries[index]; if (entry) { open(entry.path); dialog.current!.close(); } };
  return (
    <dialog ref={dialog} className="quick" aria-label={t('Schnell öffnen', 'Quick open')} onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <input autoFocus role="combobox" aria-expanded aria-controls="schnell-liste" aria-activedescendant={entries.length ? `schnell-${chosen}` : undefined} aria-label={t('Seite, Ticket, Pull Request oder Run suchen', 'Search for a page, ticket, pull request or run')} placeholder={t('Seite, Ticket, Pull Request oder Run suchen', 'Search for a page, ticket, pull request or run')} value={query}
        onChange={(event) => { setQuery(event.target.value); setCursor(0); }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); go(chosen); }
          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && entries.length) { event.preventDefault(); setCursor((chosen + (event.key === 'ArrowDown' ? 1 : entries.length - 1)) % entries.length); }
        }} />
      <ul id="schnell-liste" role="listbox" aria-label={t('Treffer', 'Results')} className="choices">{entries.map((entry, index) => (
        <li key={entry.path} id={`schnell-${index}`} role="option" aria-selected={index === chosen} onClick={() => go(index)}><Icon name={entry.icon} /><strong>{entry.label}</strong><span>{entry.detail}</span></li>
      ))}</ul>
      {entries.length === 0 && <p className="empty">{t('Nichts gefunden', 'Nothing found')}</p>}
    </dialog>
  );
}
