import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { refinementScope } from '@factory/workflow/refinement';
import type { ConversationMessage, ConversationState, TicketChange } from '@factory/workflow';
import { api, useAction, useShared } from './api.ts';
import { PageLink, linkPages } from './specification.tsx';
import { TicketDialog } from './ticket.tsx';

const STATUS = { antwortet: 'KI antwortet', bereit: 'du bist dran', beendet: 'beendet' } as const;
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

function titleOf({ topic }: ConversationState): string {
  if (topic.kind === 'refinement') return `Refinement #${topic.ticket} ${topic.title.replace(/^\[\w+\]\s*/, '')}`;
  return topic.page ? `Diskussion ${topic.page.id} ${topic.page.title}` : 'Diskussion der Spezifikation';
}

export function ConversationList() {
  const { conversations } = useShared();
  return (
    <>
      <div className="bar"><h1>Gespräche</h1></div>
      {conversations === null ? <p className="empty">Gespräche werden geladen …</p> : conversations.length === 0 ? (
        <p className="empty">Noch kein Gespräch. Starte ein Refinement an einem Ticket im <a href="#/backlog">Backlog</a> oder eine Diskussion in der <a href="#/spezifikation">Spezifikation</a>.</p>
      ) : (
        <ul className="runs">{conversations.map((entry) => (
          <li key={entry.id}><a href={`#/gespraeche/${entry.id}`}><strong>{titleOf(entry)}</strong><span className="pill">{STATUS[entry.status]}</span><span>{entry.startedBy} · {day.format(new Date(entry.startedAt))}</span></a></li>
        ))}</ul>
      )}
    </>
  );
}

/** Formular, das ein Refinement oder eine Diskussion beginnt und dorthin wechselt. */
export function StartConversation({ topic, label, initial, action, children }: {
  topic: { kind: 'refinement'; ticket: number } | { kind: 'diskussion'; page: string | null };
  label: string;
  initial: string;
  action: string;
  children?: React.ReactNode;
}) {
  const { overview } = useShared();
  const { busy, error, perform } = useAction();
  const [text, setText] = useState(initial);
  const missing = overview && overview.runtime.name === null ? overview.runtime.problem : null;
  return (
    <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      void perform(async () => { window.location.hash = `#/gespraeche/${(await api.startConversation({ ...topic, text })).id}`; });
    }}>
      <label>{label}<textarea className="plain" rows={3} required maxLength={8000} value={text} onChange={(event) => setText(event.target.value)} /></label>
      {children}
      {missing && <p className="small">{missing}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><button type="submit" className="primary" disabled={busy || missing !== null}>{busy ? 'Wird gestartet …' : action}</button></footer>
    </form>
  );
}

export function ConversationPage({ id }: { id: string }) {
  const { conversations } = useShared();
  const { busy, error, perform } = useAction();
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const conversation = conversations?.find((entry) => entry.id === id);
  const count = conversation?.messages.length ?? 0;
  useEffect(() => { if (count > 1) end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);
  if (!conversation) return <p className="empty">{conversations ? 'Dieses Gespräch gibt es nicht mehr. Gespräche liegen nur im Speicher des Dashboards, geänderte Tickets und eingereichte Notizen bleiben erhalten.' : 'Gespräch wird geladen …'}</p>;
  const { status, topic, messages } = conversation;
  const unanswered = status === 'bereit' && messages.at(-1)?.from === 'person';

  return (
    <div className="talk">
      <div className="bar">
        <h1>{titleOf(conversation)}</h1>
        <span className="pill">{STATUS[status]}</span>
        {status !== 'beendet' && <button type="button" disabled={busy} onClick={() => void perform(() => api.conversationAction(id, 'end'))}>{topic.kind === 'refinement' ? 'Refinement beenden' : 'Diskussion beenden'}</button>}
      </div>
      <div className="talk-columns">
        <section aria-label="Verlauf">
          <ol className="messages">{messages.map((message, index) => (
            <Message key={index} message={message} onAdopt={status === 'bereit' && index === messages.length - 1
              ? (answer) => setText((current) => (current ? `${current}\n${answer}` : answer)) : null} />
          ))}</ol>
          <div ref={end} role="status">
            {status === 'antwortet' && <p className="thinking">Die KI liest und antwortet … <button type="button" onClick={() => void perform(() => api.conversationAction(id, 'stop'))}>Antwort abbrechen</button></p>}
          </div>
          {(conversation.error ?? error) && <p className="error" role="alert">{conversation.error ?? error}</p>}
          {unanswered && <button type="button" disabled={busy} onClick={() => void perform(() => api.conversationAction(id, 'retry'))}>Erneut versuchen</button>}
          {status !== 'beendet' && (
            <form className="stack reply" onSubmit={(event) => {
              event.preventDefault();
              void perform(() => api.say(id, text)).then((sent) => sent && setText(''));
            }}>
              <label>Deine Nachricht<textarea className="plain" rows={4} required maxLength={8000} value={text} onChange={(event) => setText(event.target.value)} /></label>
              <footer><button type="submit" className="primary" disabled={busy || status !== 'bereit'}>Senden</button></footer>
            </form>
          )}
        </section>
        <aside>
          {topic.kind === 'refinement' ? <Scope ticket={topic.ticket} active={status !== 'beendet'} /> : <Result key={`${conversation.note?.title}|${conversation.note?.markdown}`} conversation={conversation} />}
          <p className="small">Die KI liest Commit {conversation.commit.slice(0, 8)} und kann selbst nichts ändern.</p>
        </aside>
      </div>
    </div>
  );
}

function Message({ message, onAdopt }: { message: ConversationMessage; onAdopt: ((answer: string) => void) | null }) {
  return (
    <li data-from={message.from}>
      <p className="small"><strong>{message.from === 'ki' ? 'KI' : message.author}</strong>{message.from === 'ki' && ` · ${message.author}`} · {day.format(new Date(message.at))}</p>
      <div className="prose"><Markdown remarkPlugins={[remarkGfm]}>{linkPages(message.text)}</Markdown></div>
      {message.changes.length > 0 && <ul className="changes" aria-label="Geänderte Tickets">{message.changes.map((change, index) => <Change key={index} change={change} />)}</ul>}
      {message.rejected.length > 0 && <div className="hint"><strong>Nicht übernommen</strong><ul>{message.rejected.map((entry, index) => <li key={index}>{entry.target}: {entry.reason}</li>)}</ul></div>}
      {message.questions.length > 0 && (
        <ol className="questions" aria-label="Fragen der KI">{message.questions.map((entry, index) => (
          <li key={index}>
            <strong>{entry.question}</strong>
            {entry.recommendation && <span>Empfehlung: {entry.recommendation}</span>}
            {entry.recommendation && onAdopt && <button type="button" onClick={() => onAdopt(`${entry.question} ${entry.recommendation}`)}>Empfehlung übernehmen</button>}
          </li>
        ))}</ol>
      )}
      {message.sources.length > 0 && <p className="small">Quellen: {message.sources.map((source, index) => <span key={source}>{index > 0 && ', '}<PageLink id={source} /></span>)}</p>}
    </li>
  );
}

function Change({ change }: { change: TicketChange }) {
  return (
    <li>
      <span><strong>{change.kind === 'erstellt' ? 'Neu' : 'Geändert'}:</strong> <a href={change.url} target="_blank" rel="noreferrer">#{change.number} {change.after.title}</a></span>
      <span className="small">{change.reason}</span>
      <details><summary>{change.before ? 'Neuer und bisheriger Text' : 'Text'}</summary>
        <pre>{change.after.body}</pre>
        {change.before && <><p>Bisher: {change.before.title}</p><pre>{change.before.body || 'Ohne Beschreibung'}</pre></>}
      </details>
    </li>
  );
}

function Scope({ ticket, active }: { ticket: number; active: boolean }) {
  const { overview } = useShared();
  const [selected, setSelected] = useState<number | null>(null);
  const topic = overview?.tickets.find((entry) => entry.number === ticket);
  if (!overview || !topic) return null;
  const numbers = new Set(refinementScope(topic, overview.tickets).map((entry) => entry.number));
  const open = overview.tickets.find((entry) => entry.number === selected);
  return (
    <section className="panel" aria-label="Tickets im Refinement">
      <h2>{active ? 'Diese Tickets darf die KI ändern' : 'Tickets'}</h2>
      <ul className="stories">{overview.tickets.filter((entry) => numbers.has(entry.number)).map((entry) => (
        <li key={entry.number}>
          <button type="button" className="link" onClick={() => setSelected(entry.number)}>#{entry.number} {entry.title.replace(/^\[\w+\]\s*/, '')}</button>
          <span className="pill">{entry.status ?? 'Ohne Status'}</span>
          {entry.type === 'User Story' && <span className="small">{entry.missing.length ? `Für „Ready“ fehlen ${entry.missing.length} Angaben` : 'Vollständig für „Ready“'}</span>}
        </li>
      ))}</ul>
      <p className="small">Den Status änderst nur du. Öffne dafür das Ticket.</p>
      {open && <TicketDialog key={open.number} ticket={open} onOpen={setSelected} onClose={() => setSelected(null)} />}
    </section>
  );
}

function Result({ conversation: { id, note, pullRequest, status, messages } }: { conversation: ConversationState }) {
  const { busy, error, perform } = useAction();
  const [title, setTitle] = useState(note?.title ?? '');
  const [markdown, setMarkdown] = useState(note?.markdown ?? '');
  const ready = status === 'bereit' && messages.at(-1)?.from === 'ki';
  return (
    <section className="panel" aria-label="Ergebnis">
      <h2>Ergebnis festhalten</h2>
      {pullRequest ? <p>Die Notiz ist eingereicht: <a href={pullRequest.url} target="_blank" rel="noreferrer">Pull Request #{pullRequest.number}</a>. Nach dem Merge liegt sie in der Inbox der Spezifikation.</p> : (
        <>
          <p className="small">Die KI fasst Entscheidungen und offene Fragen als Notiz zusammen. Du prüfst sie und reichst sie als Pull Request ein. Ohne Notiz geht das Gespräch mit dem Ende des Dashboards verloren.</p>
          {status !== 'beendet' && <button type="button" disabled={busy || !ready} onClick={() => void perform(() => api.conversationAction(id, 'note'))}>{note ? 'Notiz neu entwerfen' : 'Notiz entwerfen'}</button>}
          {note && (
            <form className="stack" onSubmit={(event) => { event.preventDefault(); void perform(() => api.submitNote(id, { title, markdown })); }}>
              <label>Titel<input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
              <label>Notiz<textarea rows={14} required value={markdown} onChange={(event) => setMarkdown(event.target.value)} /></label>
              <footer><button type="submit" className="primary" disabled={busy || status !== 'bereit'}>{busy ? 'Wird eingereicht …' : 'Als Pull Request einreichen'}</button></footer>
            </form>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
