import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { refinementProblem, refinementScope } from '@factory/workflow/refinement';
import type { ConversationMessage, ConversationState, TicketChange } from '@factory/workflow';
import type { ContextInput } from '../../server/conversations.ts';
import { t, locale } from './i18n.ts';
import { api, useAction, useShared } from './api.ts';
import { useChat, type LivePart } from './chat-state.tsx';
import { lineDiff } from './diff.ts';
import { Code, Markdown } from './markdown.tsx';
import { ModelSelect } from './models.tsx';
import { PageLink } from './specification.tsx';
import { Icon, IconButton, placeOf, plainTitle, shortLabel } from './ui.tsx';
import { open, useWorkbench } from './workbench.tsx';

const A2uiForm = lazy(() => import('./a2ui.tsx'));
const day = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
const titleOf = ({ topic }: ConversationState) => (topic.kind === 'refinement' ? `Refinement #${topic.ticket} ${plainTitle(topic.title)}` : topic.title);
const STATUS = { antwortet: t('KI antwortet', 'AI is answering'), bereit: t('offen', 'open'), beendet: t('beendet', 'ended') };

export function ChatPanel() {
  const { conversations } = useShared();
  const { conversation, show } = useChat();
  const { setLayout } = useWorkbench();
  const { busy, error, perform } = useAction();
  const [history, setHistory] = useState(false);
  const act = (action: 'retry' | 'stop' | 'end' | 'note') => void perform(() => api.conversationAction(conversation!.id, action));
  const refinement = conversation?.topic.kind === 'refinement';
  const ready = conversation?.status === 'bereit' && conversation.messages.at(-1)?.from === 'ki';

  return (
    <aside className="chat" aria-label="Chat">
      <header className="pane-head">
        <h2 title={conversation ? titleOf(conversation) : undefined}>{history ? t('Verlauf', 'History') : conversation ? titleOf(conversation) : 'Chat'}</h2>
        {conversation && !refinement && !history && !conversation.pullRequest && <IconButton icon="note" label={t('Ergebnis als Notiz entwerfen', 'Draft result as a note')} disabled={busy || !ready} onClick={() => act('note')} />}
        {conversation && !history && conversation.status !== 'beendet' && <IconButton icon={refinement ? 'check-all' : 'archive'} label={refinement ? t('Refinement beenden', 'End refinement') : t('Chat beenden', 'End chat')} disabled={busy} onClick={() => act('end')} />}
        <IconButton icon="add" label={t('Neuer Chat', 'New chat')} onClick={() => { setHistory(false); show(null); }} />
        <IconButton icon="history" label={t('Verlauf', 'History')} aria-pressed={history} onClick={() => setHistory(!history)} />
        <IconButton icon="close" label={t('Chat ausblenden', 'Hide chat')} onClick={() => setLayout({ chatOpen: false })} />
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {history ? (
        <nav className="tree history" aria-label={t('Gespräche', 'Conversations')}>
          {conversations?.length ? <ul>{conversations.map((entry) => (
            <li key={entry.id}><button type="button" className="row" aria-current={entry.id === conversation?.id ? 'true' : undefined} onClick={() => { setHistory(false); show(entry.id); }}><Icon name={entry.topic.kind === 'refinement' ? 'sparkle' : 'comment-discussion'} /><span className="row-text">{titleOf(entry)}</span><span className="count">{STATUS[entry.status]}</span></button></li>
          ))}</ul> : <p className="empty">{t('Noch kein Gespräch', 'No conversations yet')}</p>}
          <p className="small">{t('Gespräche sind auf diesem Rechner gespeichert und bleiben nach einem Neustart erhalten.', 'Conversations are stored on this computer and remain after a restart.')}</p>
        </nav>
      ) : (
        <>
          {conversation?.topic.kind === 'refinement' && <Scope ticket={conversation.topic.ticket} active={conversation.status !== 'beendet'} />}
          <Messages onRetry={() => act('retry')} />
          <Composer onStop={() => act('stop')} onNote={() => act('note')} />
        </>
      )}
    </aside>
  );
}

function Messages({ onRetry }: { onRetry(): void }) {
  const { conversation, live, since, send, sending, text, setText } = useChat();
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const top = useRef(0);
  const answering = conversation?.status === 'antwortet';
  const count = conversation?.messages.length ?? 0;
  useEffect(() => { atEnd.current = true; }, [conversation?.id, count]);
  // Folgt dem wachsenden Text und spät geladenen Diagrammen. Wer nach oben geblättert hat, liest dort in Ruhe weiter.
  const shown = conversation?.id;
  useEffect(() => {
    const box = list.current;
    if (!box) return undefined;
    const observer = new ResizeObserver(() => { if (atEnd.current) box.scrollTop = box.scrollHeight; top.current = box.scrollTop; });
    observer.observe(box.firstElementChild!);
    return () => observer.disconnect();
  }, [shown]);

  if (!conversation) return <Welcome />;
  const { messages, status, error, note, pullRequest } = conversation;
  const last = messages.length - 1;
  return (
    <div className="messages" ref={list} tabIndex={0} role="region" aria-label={t('Gesprächsverlauf', 'Conversation')} onScroll={({ currentTarget: box }) => {
      // Wächst der Text, meldet der Browser das Nachrücken erst danach. Nur eine Bewegung nach oben kommt von der Person.
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 60) atEnd.current = true;
      else if (box.scrollTop < top.current) atEnd.current = false;
      top.current = box.scrollTop;
    }}>
      <div className="flow">
        <ol>{messages.map((message, index) => (
          <Message key={index} message={message} onSend={status === 'bereit' && index === last && !sending ? (value) => void send(value) : null}
            onAdopt={status === 'bereit' && index === last ? (answer) => setText(text ? `${text}\n${answer}` : answer) : null} />
        ))}</ol>
        {answering && <Live parts={live} since={since} />}
        <p className="sr" role="status">{answering ? t('Die KI antwortet.', 'The AI is answering.') : messages[last]?.from === 'ki' ? t('Die Antwort ist fertig.', 'The answer is complete.') : ''}</p>
        {error && <div className="error" role="alert">{error}{messages[last]?.from === 'person' && status === 'bereit' && <button type="button" onClick={onRetry}><Icon name="refresh" /> {t('Erneut versuchen', 'Try again')}</button>}</div>}
        {(note || pullRequest) && (
          <div className="card note"><Icon name={pullRequest ? 'git-pull-request' : 'note'} /><span><strong>{note?.title ?? t('Notiz', 'Note')}</strong>{pullRequest ? <>{t('Eingereicht als', 'Submitted as')} <a href={`#/pull-requests/${pullRequest.number}`}>Pull Request #{pullRequest.number}</a></> : t('Entwurf, noch nicht eingereicht', 'Draft, not submitted yet')}</span><a className="button" href={`#/notiz/${conversation.id}`}>{pullRequest ? t('Ansehen', 'View') : t('Prüfen', 'Review')}</a></div>
        )}
      </div>
    </div>
  );
}

function Welcome() {
  const { context, setText, refine } = useChat();
  const { overview, pages, pulls } = useShared();
  const [ref] = context;
  const suggestions = ref?.kind === 'pull-request'
    ? [ref.lines ? t('Erkläre die markierten Zeilen und was daran schiefgehen kann.', 'Explain the selected lines and what could go wrong.') : t('Was ändert dieser Pull Request, und was davon ist am riskantesten?', 'What does this pull request change, and which part is the riskiest?'), t('Was sollte ich vor der Freigabe noch selbst prüfen?', 'What should I check myself before approving?'), t('Passt die Änderung zur Spezifikation? Was müsste dort angepasst werden?', 'Does the change match the specification? What would need to be updated there?')]
    : ref?.kind === 'seite'
    ? [ref.lines ? t('Erkläre die markierten Zeilen mit einem Beispiel.', 'Explain the selected lines with an example.') : t('Fasse diese Seite in drei Sätzen zusammen.', 'Summarize this page in three sentences.'), t('Was ist hier noch offen oder widersprüchlich?', 'What is still open or contradictory here?'), t('Zeig die Zusammenhänge als Diagramm.', 'Show the relationships as a diagram.')]
    : ref ? [t('Was fehlt diesem Ticket bis „Ready“?', 'What does this ticket need to be “Ready”?'), t('Welche Seiten der Spezifikation betrifft es?', 'Which specification pages does it affect?'), t('Welche Risiken siehst du?', 'What risks do you see?')]
      : [t('Wo widerspricht sich die Spezifikation?', 'Where does the specification contradict itself?'), t('Was sollte ich als Nächstes umsetzen?', 'What should I implement next?'), t('Zeig den Ablauf eines Features als Diagramm.', 'Show the flow of a feature as a diagram.')];
  const name = ref?.kind === 'seite' ? pages?.find((entry) => entry.id === ref.id)?.title : ref?.kind === 'pull-request' ? pulls?.find((entry) => entry.number === ref.number)?.title : overview?.tickets.find((entry) => ref && entry.number === ref.number)?.title;
  return (
    <div className="messages welcome">
      <Icon name="comment-discussion" />
      <h3>{refine === null ? t('Frag die KI', 'Ask the AI') : t(`Refinement von #${refine}`, `Refinement of #${refine}`)}</h3>
      {refine === null ? (
        <>
          <p>{ref ? <>{t('Sie kennt', 'It knows')} <strong>{shortLabel(ref)} {name && plainTitle(name)}</strong>{t(', weil es gerade offen ist.', ' because it is open right now.')}</> : t('Öffne eine Seite, ein Ticket oder einen Pull Request, dann kennt sie es automatisch.', 'Open a page, ticket or pull request and it knows about it automatically.')} {t('Markiere Zeilen, um gezielt darüber zu sprechen.', 'Select lines to talk about them specifically.')}</p>
          <ul>{suggestions.map((entry) => <li key={entry}><button type="button" onClick={() => { setText(entry); document.getElementById('chat-eingabe')?.focus(); }}>{entry}</button></li>)}</ul>
        </>
      ) : <RefineNotice ticket={refine} />}
    </div>
  );
}

function RefineNotice({ ticket }: { ticket: number }) {
  const { overview } = useShared();
  const topic = overview?.tickets.find((entry) => entry.number === ticket);
  if (!topic) return null;
  const feature = topic.type === 'Feature' ? topic : overview!.tickets.find((entry) => entry.number === topic.parent && entry.type === 'Feature');
  const family = topic.type === 'Feature';
  const parent = feature && refinementProblem(feature) === null ? feature.number : null;
  return <p>{t(
    `Mit dem Absenden beauftragst du die KI. Sie ändert dann ohne weitere Rückfrage #${ticket}${family ? ' und seine Stories' : ''}${parent ? ` und legt neue Stories unter #${parent} an` : ''}. Bis du das Refinement beendest, startet das Feature nicht.`,
    `Sending gives the AI its task. It then changes #${ticket}${family ? ' and its stories' : ''}${parent ? ` and creates new stories under #${parent}` : ''} without asking again. The feature cannot start until you end the refinement.`,
  )}</p>;
}

const READ: [string, string] = [t('Liest', 'Reading'), t('Gelesen', 'Read')];
const SEARCH: [string, string] = [t('Sucht', 'Searching'), t('Gesucht', 'Searched')];
const FILES: [string, string] = [t('Sucht Dateien', 'Finding files'), t('Dateien gesucht', 'Found files')];
const VERBS: Record<string, [string, string]> = { view: READ, Read: READ, grep: SEARCH, Grep: SEARCH, glob: FILES, Glob: FILES };

/** Seiten der Spezifikation sind im Schritt anklickbar. */
function Step({ tool, target, state }: { tool: string; target: string; state: 'läuft' | 'fertig' | 'fehler' }) {
  const id = /\/([A-Z]+-\d+)[^/]*\.md$/.exec(target)?.[1];
  const verb = VERBS[tool]?.[state === 'läuft' ? 0 : 1] ?? tool;
  return <li className="step" data-state={state}><Icon name={state === 'läuft' ? 'loading' : state === 'fertig' ? 'check' : 'circle-slash'} spin={state === 'läuft'} /><span>{verb} {id ? <a href={`#/spezifikation/${id}`}>{target.split('/').at(-1)}</a> : <code>{target || '…'}</code>}{state === 'fehler' && t(' (abgelehnt oder fehlgeschlagen)', ' (denied or failed)')}</span></li>;
}

/**
 * Steht während der ganzen Antwort da. Claude-Modelle liefern über GitHub Copilot längeren Text erst am Ende,
 * ob die KI gerade denkt oder schreibt, ist bis dahin nicht zu erkennen.
 */
function Working({ since }: { since: number | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
  return <p className="working"><Icon name="loading" spin /> {t('Arbeitet an der Antwort …', 'Working on the answer …')}{seconds > 0 && <span>{seconds} s</span>}</p>;
}

function Live({ parts, since }: { parts: LivePart[]; since: number | null }) {
  const { overview } = useShared();
  return (
    <div className="message" data-from="ki">
      <p className="author"><Icon name="sparkle" /><strong>{t('KI', 'AI')}</strong> <span>{overview?.chat.name}</span></p>
      {parts.map((part) => (part.kind === 'text' ? <Markdown key={part.id} text={part.text} unfinished /> : <ul key={part.id} className="steps"><Step {...part} /></ul>))}
      <Working since={since} />
    </div>
  );
}

function Message({ message, onSend, onAdopt }: { message: ConversationMessage; onSend: ((text: string) => void) | null; onAdopt: ((answer: string) => void) | null }) {
  const [copied, setCopied] = useState(false);
  const failed = message.steps.filter((step) => !step.ok).length;
  return (
    <li className="message" data-from={message.from}>
      <p className="author"><Icon name={message.from === 'ki' ? 'sparkle' : 'account'} /><strong>{message.from === 'ki' ? t('KI', 'AI') : message.author}</strong> <span>{message.from === 'ki' && `${message.author}${message.model && !message.author.includes(message.model) ? t(`, geantwortet hat ${message.model}`, `, answered by ${message.model}`) : ''}`}</span>
        <time dateTime={message.at}>{day.format(new Date(message.at))}</time></p>
      {message.steps.length > 0 && (
        <details className="steps"><summary><Icon name="chevron-right" />{message.steps.length} {message.steps.length === 1 ? t('Schritt', 'step') : t('Schritte', 'steps')}{failed > 0 && t(`, ${failed} abgelehnt oder fehlgeschlagen`, `, ${failed} denied or failed`)}</summary>
          <ul>{message.steps.map((step, index) => <Step key={index} tool={step.tool} target={step.target} state={step.ok ? 'fertig' : 'fehler'} />)}</ul>
        </details>
      )}
      <Markdown text={message.text} />
      {message.context.length > 0 && <p className="chips" aria-label={t('Kontext', 'Context')}>{message.context.map((ref) => <a key={placeOf(ref)} className="chip" href={placeOf(ref)} title={ref.title}><Icon name={ref.kind === 'seite' ? 'markdown' : 'issues'} />{shortLabel(ref)}</a>)}</p>}
      {message.surfaces.map((surface, index) => <Suspense key={index} fallback={<p className="thinking">{t('Formular wird geladen …', 'Loading form …')}</p>}><A2uiForm surface={surface} onSend={onSend} /></Suspense>)}
      {message.changes.length > 0 && <ul className="changes" aria-label={t('Geänderte Tickets', 'Changed tickets')}>{message.changes.map((change, index) => <Change key={index} change={change} />)}</ul>}
      {message.rejected.length > 0 && <div className="hint"><strong>{t('Nicht übernommen', 'Not applied')}</strong><ul>{message.rejected.map((entry, index) => <li key={index}>{entry.target}: {entry.reason}</li>)}</ul></div>}
      {message.questions.length > 0 && (
        <ol className="questions" aria-label={t('Fragen der KI', 'Questions from the AI')}>{message.questions.map((entry, index) => (
          <li key={index} className="card">
            <strong>{entry.question}</strong>
            {entry.recommendation && <span>{t('Empfehlung:', 'Recommendation:')} {entry.recommendation}</span>}
            {entry.recommendation && onAdopt && <button type="button" onClick={() => onAdopt(`${entry.question} ${entry.recommendation}`)}>{t('Empfehlung übernehmen', 'Use recommendation')}</button>}
          </li>
        ))}</ol>
      )}
      {message.from === 'ki' && (
        <div className="message-foot">
          {message.sources.length > 0 && <p className="chips" aria-label={t('Quellen', 'Sources')}>{message.sources.map((source) => <PageLink key={source} id={source} />)}</p>}
          <IconButton icon={copied ? 'check' : 'copy'} label={t('Antwort kopieren', 'Copy answer')} onClick={() => void navigator.clipboard.writeText(message.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })} />
        </div>
      )}
    </li>
  );
}

function Change({ change }: { change: TicketChange }) {
  return (
    <li className="card">
      <span><Icon name={change.kind === 'erstellt' ? 'diff-added' : 'diff-modified'} /> <strong>{change.kind === 'erstellt' ? t('Neu', 'New') : t('Geändert', 'Changed')}:</strong> <a href={`#/tickets/${change.number}`}>#{change.number} {plainTitle(change.after.title)}</a></span>
      <span className="small">{change.reason}</span>
      <details><summary><Icon name="chevron-right" />{change.before ? t('Unterschiede', 'Differences') : 'Text'}</summary>
        {change.before ? <Code source={lineDiff(`${change.before.title}\n\n${change.before.body}`, `${change.after.title}\n\n${change.after.body}`)} language="diff" /> : <Markdown text={change.after.body} />}
      </details>
    </li>
  );
}

function Scope({ ticket, active }: { ticket: number; active: boolean }) {
  const { overview } = useShared();
  const topic = overview?.tickets.find((entry) => entry.number === ticket);
  if (!overview || !topic) return null;
  const numbers = new Set(refinementScope(topic, overview.tickets).map((entry) => entry.number));
  const entries = overview.tickets.filter((entry) => numbers.has(entry.number));
  return (
    <section className="scope" aria-label={t('Tickets im Refinement', 'Tickets in this refinement')}>
      <p>{active ? t('Diese Tickets darf die KI ändern. Den Status änderst nur du.', 'The AI may change these tickets. Only you change their status.') : t('Tickets dieses Refinements', 'Tickets of this refinement')}</p>
      <ul>{entries.map((entry) => (
        <li key={entry.number}><a href={`#/tickets/${entry.number}`}>#{entry.number} {plainTitle(entry.title)}</a>{entry.type === 'User Story' && <span className="small">{entry.missing.length ? t(`Für „Ready“ fehlen ${entry.missing.length} Angaben`, `${entry.missing.length} details missing for “Ready”`) : t('Vollständig für „Ready“', 'Complete for “Ready”')}</span>}</li>
      ))}</ul>
    </section>
  );
}

interface Choice { key: string; icon: string; label: string; detail: string; run(): void }

function Composer({ onStop, onNote }: { onStop(): void; onNote(): void }) {
  const chat = useChat();
  const { conversation, text, setText, refine, setRefine, pinned, togglePin, followEditor, setFollowEditor, context, sending, error, send, show } = chat;
  const { overview, pages, pulls } = useShared();
  const { focus } = useWorkbench();
  const input = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const [dismissed, setDismissed] = useState('');
  const answering = conversation?.status === 'antwortet';
  const missing = overview?.chat.name === null ? overview.chat.problem : null;
  const ticketInFocus = focus?.kind === 'ticket' ? overview?.tickets.find((entry) => entry.number === focus.number) : undefined;
  const refinable = ticketInFocus && refinementProblem(ticketInFocus) === null ? ticketInFocus : null;

  const before = text.slice(0, input.current?.selectionStart ?? text.length);
  const command = /^\/(\w*)$/.exec(text);
  const mention = /(?:^|\s)#([\p{L}\d-]*)$/u.exec(before);
  const attach = (ref: ContextInput) => {
    const start = before.length - mention![1]!.length - 1;
    setText(text.slice(0, start) + text.slice(before.length));
    if (!pinned.some((entry) => shortLabel(entry) === shortLabel(ref))) togglePin(ref);
  };
  let choices: Choice[] = [];
  if (text !== dismissed && command) {
    choices = [
      { key: 'neu', icon: 'add', label: t('/neu', '/new'), detail: t('Neuen Chat beginnen', 'Start a new chat'), run: () => { setText(''); show(null); } },
      ...(conversation?.topic.kind === 'diskussion' && conversation.messages.at(-1)?.from === 'ki' && !conversation.pullRequest ? [{ key: 'notiz', icon: 'note', label: t('/notiz', '/note'), detail: t('Ergebnis als Notiz entwerfen', 'Draft result as a note'), run: () => { setText(''); onNote(); } }] : []),
      ...(refinable ? [{ key: 'refine', icon: 'sparkle', label: '/refine', detail: t(`#${refinable.number} mit KI refinen`, `Refine #${refinable.number} with AI`), run: () => chat.prepareRefinement(refinable) }] : []),
    ].filter((entry) => entry.label.startsWith(`/${command[1]!.toLowerCase()}`));
  } else if (text !== dismissed && mention) {
    const word = mention[1]!.toLowerCase();
    choices = [
      ...(pages ?? []).map((page): Choice => ({ key: page.id, icon: 'markdown', label: page.id, detail: page.title, run: () => attach({ kind: 'seite', id: page.id, lines: null }) })),
      ...(overview?.tickets ?? []).map((ticket): Choice => ({ key: `t${ticket.number}`, icon: 'issues', label: `#${ticket.number}`, detail: plainTitle(ticket.title), run: () => attach({ kind: 'ticket', number: ticket.number }) })),
      ...(pulls ?? []).map((pull): Choice => ({ key: `p${pull.number}`, icon: 'git-pull-request', label: `PR #${pull.number}`, detail: pull.title, run: () => attach({ kind: 'pull-request', number: pull.number, lines: null }) })),
    ].filter((entry) => `${entry.label} ${entry.detail}`.toLowerCase().includes(word)).slice(0, 8);
  }
  const chosen = Math.min(cursor, choices.length - 1);
  const pick = (choice: Choice) => { choice.run(); setCursor(0); input.current?.focus(); };

  if (conversation?.status === 'beendet') return <div className="composer-end"><p className="small">{conversation.topic.kind === 'refinement' ? t('Dieses Refinement ist beendet.', 'This refinement has ended.') : t('Dieser Chat ist beendet.', 'This chat has ended.')}</p><button type="button" className="primary" onClick={() => show(null)}><Icon name="add" /> {t('Neuer Chat', 'New chat')}</button></div>;
  return (
    <form className="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {(error ?? missing) && <p className="error" role="alert">{error ?? missing}</p>}
      {choices.length > 0 && (
        <ul className="choices" role="listbox" id="chat-auswahl" aria-label={command ? t('Befehle', 'Commands') : t('Kontext hinzufügen', 'Add context')}>{choices.map((choice, index) => (
          <li key={choice.key} id={`auswahl-${index}`} role="option" aria-selected={index === chosen} onPointerDown={(event) => { event.preventDefault(); pick(choice); }}><Icon name={choice.icon} /><strong>{choice.label}</strong><span>{choice.detail}</span></li>
        ))}</ul>
      )}
      <div className="composer-box">
        <div className="chips" role="group" aria-label={t('Kontext der nächsten Nachricht', 'Context of the next message')}>
          <button type="button" className="chip" aria-label={t('Kontext hinzufügen', 'Add context')} title={t('Kontext hinzufügen (#)', 'Add context (#)')} onClick={() => { setText(`${text}${text && !/\s$/.test(text) ? ' ' : ''}#`); input.current?.focus(); }}><Icon name="attach" /></button>
          {focus && <button type="button" className="chip" aria-pressed={followEditor} title={followEditor ? t('Im Editor offen und Teil der Nachricht. Klicken zum Ausschließen.', 'Open in the editor and part of the message. Click to exclude.') : t('Nicht Teil der Nachricht. Klicken zum Aufnehmen.', 'Not part of the message. Click to include.')} onClick={() => setFollowEditor(!followEditor)}><Icon name={followEditor ? 'eye' : 'eye-closed'} />{shortLabel(focus)}</button>}
          {pinned.filter((ref) => context.includes(ref)).map((ref) => <button key={shortLabel(ref)} type="button" className="chip" title={t('Entfernen', 'Remove')} aria-label={t(`${shortLabel(ref)} entfernen`, `Remove ${shortLabel(ref)}`)} onClick={() => togglePin(ref)}><Icon name="close" />{shortLabel(ref)}</button>)}
        </div>
        <textarea ref={input} id="chat-eingabe" aria-label={t('Nachricht an die KI', 'Message to the AI')} rows={2} maxLength={8000} value={text}
          placeholder={refine === null ? t('Frag etwas, # für Kontext, / für Befehle', 'Ask anything, # for context, / for commands') : t('Auftrag für das Refinement', 'Task for the refinement')}
          role="combobox" aria-expanded={choices.length > 0} aria-controls="chat-auswahl" aria-autocomplete="list" aria-activedescendant={choices.length ? `auswahl-${chosen}` : undefined}
          onChange={(event) => { setText(event.target.value); setCursor(0); setDismissed(''); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (choices.length) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setCursor((chosen + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length); return; }
              if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); pick(choices[chosen]!); return; }
              if (event.key === 'Escape') { event.preventDefault(); setDismissed(text); return; }
            }
            if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!answering) void send(); }
          }} />
        <div className="composer-bar">
          <select aria-label={t('Modus', 'Mode')} value={refine === null && conversation?.topic.kind !== 'refinement' ? 'fragen' : 'refinement'} disabled={conversation !== null} title={refinable || refine !== null ? undefined : t('Für ein Refinement öffne zuerst ein Ticket vor „Doing“.', 'To refine, first open a ticket that is not in “Doing” yet.')}
            onChange={(event) => { if (event.target.value === 'fragen') setRefine(null); else if (refinable) chat.prepareRefinement(refinable); }}>
            <option value="fragen">{t('Fragen', 'Ask')}</option>
            <option value="refinement" disabled={!refinable && refine === null && conversation === null}>Refinement{refinable ? ` #${refinable.number}` : refine !== null ? ` #${refine}` : ''}</option>
          </select>
          <ModelSelect use="chat" disabled={answering} />
          {answering
            ? <IconButton icon="debug-stop" label={t('Antwort abbrechen', 'Stop answer')} onClick={onStop} />
            : <button type="submit" className="icon send" aria-label={t('Senden', 'Send')} title={t('Senden (Eingabetaste)', 'Send (Enter)')} disabled={sending || !text.trim() || missing !== null}><Icon name={sending ? 'loading' : 'send'} spin={sending} /></button>}
        </div>
      </div>
    </form>
  );
}

/** Notiz im Editor: links der Text, rechts die Vorschau. */
export function NotePage({ id }: { id: string }) {
  const { conversations } = useShared();
  const conversation = conversations?.find((entry) => entry.id === id);
  if (!conversation?.note) return <p className="empty">{conversations ? t('Diese Notiz gibt es nicht mehr.', 'This note no longer exists.') : t('Notiz wird geladen …', 'Loading note …')}</p>;
  return <NoteForm key={`${conversation.note.title}|${conversation.note.markdown}`} conversation={conversation} note={conversation.note} />;
}

function NoteForm({ conversation: { id, pullRequest, status }, note }: { conversation: ConversationState; note: { title: string; markdown: string } }) {
  const { busy, error, perform } = useAction();
  const [title, setTitle] = useState(note.title);
  const [markdown, setMarkdown] = useState(note.markdown);
  return (
    <div className="page wide">
      <h1>{t('Notiz für die Spezifikation', 'Note for the specification')}</h1>
      {pullRequest
        ? <p className="lead" role="status">{t('Die Notiz ist eingereicht:', 'The note has been submitted:')} <a href={`#/pull-requests/${pullRequest.number}`}>Pull Request #{pullRequest.number}</a>. {t('Nach dem Merge liegt sie in der Inbox der Spezifikation.', 'After the merge it is in the inbox of the specification.')}</p>
        : <p className="lead">{t('Prüfe den Entwurf und reiche ihn als Pull Request ein. Die Seiten der Spezifikation ändern sich erst danach, mit dem Capture.', 'Review the draft and submit it as a pull request. The specification pages only change afterwards, with the capture.')}</p>}
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void perform(() => api.submitNote(id, { title, markdown })); }}>
        <label>{t('Titel', 'Title')}<input required maxLength={120} readOnly={pullRequest !== null} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <div className="note-columns">
          <label>{t('Notiz', 'Note')}<textarea rows={20} required readOnly={pullRequest !== null} value={markdown} onChange={(event) => setMarkdown(event.target.value)} /></label>
          <section aria-label={t('Vorschau', 'Preview')}><Markdown text={markdown} /></section>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {!pullRequest && <footer><button type="submit" className="primary" disabled={busy || status !== 'bereit'}>{busy ? t('Wird eingereicht …', 'Submitting …') : t('Als Pull Request einreichen', 'Submit as pull request')}</button></footer>}
      </form>
    </div>
  );
}

/** Öffnet einen frischen Notizentwurf im Editor. */
export function useOpenDraftedNote(): void {
  const { conversation } = useChat();
  const key = conversation?.note && !conversation.pullRequest ? `${conversation.id}|${conversation.note.markdown}` : null;
  const seen = useRef<{ id: string | null; key: string | null }>({ id: null, key: null });
  const id = conversation?.id ?? null;
  useEffect(() => {
    const known = seen.current;
    seen.current = { id, key };
    if (known.id === id && key && key !== known.key) open(`notiz/${id}`);
  }, [id, key]);
}
