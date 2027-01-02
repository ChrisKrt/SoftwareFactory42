import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AGENTS } from '@factory/workflow/agents';
import type { AgentId, ConversationMessage, ConversationState, View } from '@factory/workflow';
import type { ContextInput } from '../../server/conversations.ts';
import { language, locale, t } from './i18n.ts';
import { api, useAction, useShared } from './api.ts';
import { useChat, type LivePart } from './chat-state.tsx';
import { Markdown, TicketLink } from './markdown.tsx';
import { ModelSelect } from './models.tsx';
import { Proposals } from './proposals.tsx';
import { PageLink } from './specification.tsx';
import { Icon, IconButton, placeOf, plainTitle, shortLabel } from './ui.tsx';
import { useWorkbench } from './workbench.tsx';

const A2uiForm = lazy(() => import('./a2ui.tsx'));
const day = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
const agentTitle = (agent: AgentId | null) => (agent ? AGENTS[agent].title[language] : t('KI', 'AI'));
const placeLabel = (view: View) => (view.kind === 'ticket' ? `#${view.number}` : view.kind === 'pull-request' ? `PR #${view.number}` : view.kind === 'seite' ? view.id : view.kind === 'inbox' ? 'Inbox' : t('Allgemein', 'General'));

export function ChatPanel() {
  const { conversations } = useShared();
  const { conversation, agent, show } = useChat();
  const { setLayout } = useWorkbench();
  const { error, perform } = useAction();
  const [history, setHistory] = useState(false);
  const act = (action: 'retry' | 'stop') => void perform(() => api.conversationAction(conversation!.id, action));

  return (
    <aside className="chat" aria-label="Chat">
      <header className="pane-head">
        <h2 title={conversation?.title}>{history ? t('Verlauf', 'History') : conversation?.title ?? agentTitle(agent)}</h2>
        <IconButton icon="add" label={t('Neuer Chat', 'New chat')} onClick={() => { setHistory(false); show(null); }} />
        <IconButton icon="history" label={t('Verlauf', 'History')} aria-pressed={history} onClick={() => setHistory(!history)} />
        <IconButton icon="close" label={t('Chat ausblenden', 'Hide chat')} onClick={() => setLayout({ chatOpen: false })} />
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {history ? (
        <nav className="tree history" aria-label={t('Gespräche', 'Conversations')}>
          {conversations?.length ? <ul>{conversations.map((entry) => (
            <li key={entry.id}><button type="button" className="row" aria-current={entry.id === conversation?.id ? 'true' : undefined} onClick={() => { setHistory(false); show(entry); }}><Icon name={entry.status === 'antwortet' ? 'loading' : 'comment-discussion'} spin={entry.status === 'antwortet'} /><span className="row-id">{placeLabel(entry.view)}</span><span className="row-text">{entry.title}</span>{entry.status === 'antwortet' && <span className="count">{t('antwortet', 'answering')}</span>}</button></li>
          ))}</ul> : <p className="empty">{t('Noch kein Gespräch', 'No conversations yet')}</p>}
          <p className="small">{t('Gespräche sind auf diesem Rechner gespeichert und bleiben nach einem Neustart erhalten.', 'Conversations are stored on this computer and remain after a restart.')}</p>
        </nav>
      ) : (
        <>
          <Messages onRetry={() => act('retry')} />
          <Composer onStop={() => act('stop')} />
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
  const { messages, status, error } = conversation;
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
          <Message key={`${conversation.id}-${index}`} conversation={conversation} message={message} onSend={status === 'bereit' && index === last && !sending ? (value) => void send(value) : null}
            onAdopt={status === 'bereit' && index === last ? (answer) => setText(text ? `${text}\n${answer}` : answer) : null} />
        ))}</ol>
        {answering && <Live agent={messages[last]?.agent ?? null} parts={live} since={since} />}
        <p className="sr" role="status">{answering ? t('Die KI antwortet.', 'The AI is answering.') : messages[last]?.from === 'ki' ? t('Die Antwort ist fertig.', 'The answer is complete.') : ''}</p>
        {error && <div className="error" role="alert">{error}{messages[last]?.from === 'person' && status === 'bereit' && <button type="button" onClick={onRetry}><Icon name="refresh" /> {t('Erneut versuchen', 'Try again')}</button>}</div>}
      </div>
    </div>
  );
}

const PURPOSE: Record<AgentId, string> = {
  inbox: t('Ordnet Tickets der Inbox ein, findet Duplikate und die Story, die ein Bug verletzt.', 'Sorts inbox tickets, finds duplicates and the story a bug violates.'),
  refinement: t('Arbeitet Tickets aus, schneidet Stories und prüft sie auf „Ready“. Den Security-Experten zieht er selbst hinzu.', 'Refines tickets, splits stories and checks whether they are “Ready”. It consults the security expert by itself.'),
  spezifikation: t('Erklärt Seiten, findet Widersprüche und entwirft Änderungen.', 'Explains pages, finds contradictions and drafts changes.'),
  review: t('Erklärt die Änderung, nennt Risiken und gleicht sie mit der Spezifikation ab.', 'Explains the change, names risks and compares it with the specification.'),
  security: t('Schreibt Abuse Stories und Threat Model und sucht fehlende Threats.', 'Writes abuse stories and the threat model and looks for missing threats.'),
  allgemein: t('Beantwortet Fragen zu Spezifikation, Tickets, Pull Requests und Code.', 'Answers questions about specification, tickets, pull requests and code.'),
};

/** Häufige Aufträge. Ein Klick sendet sie ab. */
function suggestionsFor(agent: AgentId, view: View, ref: ContextInput | undefined): string[] {
  const marked = ref !== undefined && (ref.kind === 'ticket' ? ref.marked != null : ref.lines !== null);
  switch (agent) {
    case 'inbox': return view.kind === 'inbox' ? [t('Sortiere die Inbox vor.', 'Sort the inbox.'), t('Welche Tickets gehören zusammen?', 'Which tickets belong together?'), t('Worüber sollte ich zuerst entscheiden?', 'What should I decide on first?')]
      : [t('Ordne dieses Ticket ein.', 'Sort this ticket.'), t('Gibt es dazu schon ein Ticket?', 'Is there already a ticket for this?'), t('Was fehlt, um darüber zu entscheiden?', 'What is missing to decide on it?')];
    case 'refinement': return [t('Arbeite dieses Ticket aus.', 'Refine this ticket.'), t('Was fehlt diesem Ticket bis „Ready“?', 'What does this ticket need to be “Ready”?'), t('Welche Seiten der Spezifikation betrifft es?', 'Which specification pages does it affect?')];
    case 'security': return [t('Überarbeite Abuse Stories und Threat Model.', 'Revise the abuse stories and threat model.'), t('Welche Threats fehlen?', 'Which threats are missing?'), t('Welche Maßnahmen gibt es im Code schon?', 'Which measures already exist in the code?')];
    case 'review': return [marked ? t('Erkläre die markierten Zeilen und was daran schiefgehen kann.', 'Explain the selected lines and what could go wrong.') : t('Was ändert dieser Pull Request, und was davon ist am riskantesten?', 'What does this pull request change, and which part is the riskiest?'), t('Was sollte ich vor der Freigabe noch selbst prüfen?', 'What should I check myself before approving?'), t('Passt die Änderung zur Spezifikation? Was müsste dort angepasst werden?', 'Does the change match the specification? What would need to be updated there?')];
    case 'spezifikation': return [marked ? t('Erkläre die markierten Zeilen mit einem Beispiel.', 'Explain the selected lines with an example.') : t('Fasse diese Seite in drei Sätzen zusammen.', 'Summarize this page in three sentences.'), t('Was ist hier noch offen oder widersprüchlich?', 'What is still open or contradictory here?'), t('Zeig die Zusammenhänge als Diagramm.', 'Show the relationships as a diagram.')];
    case 'allgemein': return [t('Wo widerspricht sich die Spezifikation?', 'Where does the specification contradict itself?'), t('Was sollte ich als Nächstes umsetzen?', 'What should I implement next?'), t('Zeig den Ablauf eines Features als Diagramm.', 'Show the flow of a feature as a diagram.')];
  }
}

function Welcome() {
  const { context, agent, blocked, send } = useChat();
  const { chatView } = useWorkbench();
  const { overview, pages, pulls } = useShared();
  const [ref] = context;
  const name = ref?.kind === 'seite' ? pages?.find((entry) => entry.id === ref.id)?.title : ref?.kind === 'pull-request' ? pulls?.find((entry) => entry.number === ref.number)?.title : overview?.tickets.find((entry) => ref && entry.number === ref.number)?.title;
  return (
    <div className="messages welcome">
      <Icon name="sparkle" />
      <h3>{agentTitle(agent)}</h3>
      <p>{PURPOSE[agent]} {ref ? <>{t('Kennt', 'Knows')} <strong>{shortLabel(ref)} {name && plainTitle(name)}</strong>{t(', weil es gerade offen ist.', ' because it is open right now.')}</> : chatView.kind === 'inbox' && t('Kennt alle Tickets der Inbox.', 'Knows all inbox tickets.')}</p>
      <ul>{suggestionsFor(agent, chatView, ref).map((entry) => <li key={entry}><button type="button" disabled={blocked} onClick={() => void send(entry)}>{entry}</button></li>)}</ul>
    </div>
  );
}

const READ: [string, string] = [t('Liest', 'Reading'), t('Gelesen', 'Read')];
const SEARCH: [string, string] = [t('Sucht', 'Searching'), t('Gesucht', 'Searched')];
const FILES: [string, string] = [t('Sucht Dateien', 'Finding files'), t('Dateien gesucht', 'Found files')];
const VERBS: Record<string, [string, string]> = { view: READ, Read: READ, grep: SEARCH, Grep: SEARCH, glob: FILES, Glob: FILES, github_search: [t('Durchsucht Tickets nach', 'Searching tickets for'), t('Tickets durchsucht nach', 'Searched tickets for')], github_ticket: [t('Liest Ticket', 'Reading ticket'), t('Ticket gelesen', 'Read ticket')], github_pull_request: [t('Liest Pull Request', 'Reading pull request'), t('Pull Request gelesen', 'Read pull request')] };

/** Seiten der Spezifikation sind im Schritt anklickbar. */
function Step({ tool, target, state }: { tool: string; target: string; state: 'läuft' | 'fertig' | 'fehler' }) {
  const id = /\/([A-Z]+-\d+)[^/]*\.md$/.exec(target)?.[1];
  const verb = VERBS[tool]?.[state === 'läuft' ? 0 : 1] ?? tool;
  return <li className="step" data-state={state}><Icon name={state === 'läuft' ? 'loading' : state === 'fertig' ? 'check' : 'circle-slash'} spin={state === 'läuft'} /><span>{verb} {id ? <a href={`#/spezifikation/${id}`}>{target.split('/').at(-1)}</a> : /^#\d+$/.test(target) ? <TicketLink number={Number(target.slice(1))} /> : <code>{target || '…'}</code>}{state === 'fehler' && t(' (abgelehnt oder fehlgeschlagen)', ' (denied or failed)')}</span></li>;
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

function Live({ agent, parts, since }: { agent: AgentId | null; parts: LivePart[]; since: number | null }) {
  const { overview } = useShared();
  return (
    <div className="message" data-from="ki">
      <p className="author"><Icon name="sparkle" /><strong>{agentTitle(agent)}</strong> <span>{overview?.chat.name}</span></p>
      {parts.map((part) => (part.kind === 'text' ? <Markdown key={part.id} text={part.text} unfinished /> : <ul key={part.id} className="steps"><Step {...part} /></ul>))}
      <Working since={since} />
    </div>
  );
}

function Message({ conversation, message, onSend, onAdopt }: { conversation: ConversationState; message: ConversationMessage; onSend: ((text: string) => void) | null; onAdopt: ((answer: string) => void) | null }) {
  const [copied, setCopied] = useState(false);
  const failed = message.steps.filter((step) => !step.ok).length;
  return (
    <li className="message" data-from={message.from}>
      <p className="author"><Icon name={message.from === 'ki' ? 'sparkle' : 'account'} /><strong>{message.from === 'ki' ? agentTitle(message.agent) : message.author}</strong> <span>{message.from === 'ki' && `${message.author}${message.model && !message.author.includes(message.model) ? t(`, geantwortet hat ${message.model}`, `, answered by ${message.model}`) : ''}`}</span>
        <time dateTime={message.at}>{day.format(new Date(message.at))}</time></p>
      {message.steps.length > 0 && (
        <details className="steps"><summary><Icon name="chevron-right" />{message.steps.length} {message.steps.length === 1 ? t('Schritt', 'step') : t('Schritte', 'steps')}{failed > 0 && t(`, ${failed} abgelehnt oder fehlgeschlagen`, `, ${failed} denied or failed`)}</summary>
          <ul>{message.steps.map((step, index) => <Step key={index} tool={step.tool} target={step.target} state={step.ok ? 'fertig' : 'fehler'} />)}</ul>
        </details>
      )}
      <Markdown text={message.text} />
      {message.context.length > 0 && <p className="chips" aria-label={t('Kontext', 'Context')}>{message.context.map((ref) => <a key={placeOf(ref)} className="chip" href={placeOf(ref)} title={ref.title}><Icon name={ref.kind === 'seite' ? 'markdown' : 'issues'} />{shortLabel(ref)}</a>)}</p>}
      {message.surfaces.map((surface, index) => <Suspense key={index} fallback={<p className="thinking">{t('Formular wird geladen …', 'Loading form …')}</p>}><A2uiForm surface={surface} onSend={onSend} /></Suspense>)}
      {message.proposals.length > 0 && <Proposals conversation={conversation.id} proposals={message.proposals} disabled={conversation.status === 'antwortet'} />}
      {message.notices.length > 0 && <ul className="hint" aria-label={t('Hinweise', 'Notices')}>{message.notices.map((entry, index) => <li key={index}>{entry}</li>)}</ul>}
      {message.rejected.length > 0 && <div className="hint"><strong>{t('Verworfen', 'Rejected')}</strong><ul>{message.rejected.map((entry, index) => <li key={index}>{entry.target}: {entry.reason}</li>)}</ul></div>}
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

interface Choice { key: string; icon: string; label: string; detail: string; run(): void }

function Composer({ onStop }: { onStop(): void }) {
  const { conversation, text, setText, agents, agent, setAgent, pinned, togglePin, followEditor, setFollowEditor, context, sending, error, send, show } = useChat();
  const { overview, pages, pulls } = useShared();
  const { focus } = useWorkbench();
  const input = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const [dismissed, setDismissed] = useState('');
  const answering = conversation?.status === 'antwortet';
  const missing = overview?.chat.name === null ? overview.chat.problem : null;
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
          {focus?.kind === 'ticket' ? <span className="chip" title={t('Ticket dieser Ansicht. Markiere darin Text, um gezielt darüber zu sprechen.', 'Ticket of this view. Select text in it to talk about it specifically.')}><Icon name="eye" />{shortLabel(focus)}</span> : focus && <button type="button" className="chip" aria-pressed={followEditor} title={followEditor ? t('Im Editor offen und Teil der Nachricht. Klicken zum Ausschließen.', 'Open in the editor and part of the message. Click to exclude.') : t('Nicht Teil der Nachricht. Klicken zum Aufnehmen.', 'Not part of the message. Click to include.')} onClick={() => setFollowEditor(!followEditor)}><Icon name={followEditor ? 'eye' : 'eye-closed'} />{shortLabel(focus)}</button>}
          {pinned.filter((ref) => context.includes(ref)).map((ref) => <button key={shortLabel(ref)} type="button" className="chip" title={t('Entfernen', 'Remove')} aria-label={t(`${shortLabel(ref)} entfernen`, `Remove ${shortLabel(ref)}`)} onClick={() => togglePin(ref)}><Icon name="close" />{shortLabel(ref)}</button>)}
        </div>
        <textarea ref={input} id="chat-eingabe" aria-label={t('Nachricht an die KI', 'Message to the AI')} rows={2} maxLength={8000} value={text}
          placeholder={t('Frag etwas, # für Kontext', 'Ask anything, # for context')}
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
          <select aria-label="Agent" title={PURPOSE[agent]} value={agent} disabled={answering} onChange={(event) => setAgent(event.target.value as AgentId)}>
            {agents.map((entry) => <option key={entry} value={entry}>{agentTitle(entry)}</option>)}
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
