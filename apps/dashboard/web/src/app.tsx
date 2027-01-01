import { useEffect, useState } from 'react';
import { inInbox } from '@factory/workflow/model';
import { applyLanguage, language, t } from './i18n.ts';
import { SharedProvider, api, useAction, useShared, useSharedState } from './api.ts';
import { BacklogTree, Board } from './board.tsx';
import { ChatPanel, NotePage, useOpenDraftedNote } from './chat.tsx';
import { ChatProvider, useChat } from './chat-state.tsx';
import { CommitPage, GitPage } from './git.tsx';
import { HarnessPage, HarnessTree, harnessLabel } from './harness.tsx';
import { ModelsPage } from './models.tsx';
import { PipelineTree, PipelinesPage } from './pipelines.tsx';
import { PullRequestList, PullRequestPage, PullRequestTree, pullIcon } from './pull-requests.tsx';
import { InboxPage } from './inbox.tsx';
import { QuickOpen } from './quick-open.tsx';
import { RunList, RunPage, RunTree } from './run.tsx';
import { toggleScheme, useScheme } from './scheme.ts';
import { SpecificationPage, SpecificationTree } from './specification.tsx';
import { TicketPage } from './ticket.tsx';
import { Icon, IconButton, TYPE_ICON, plainTitle } from './ui.tsx';
import { Sash, WorkbenchProvider, areaOf, open, useWorkbench } from './workbench.tsx';
import type { Area } from './workbench.tsx';

export function App() {
  const shared = useSharedState();
  return <SharedProvider value={shared}><WorkbenchProvider><ChatProvider><Workbench /></ChatProvider></WorkbenchProvider></SharedProvider>;
}

/** `page` zeigt den Editor, `side` die Seitenleiste. Ohne `side` nutzt der Bereich die ganze Breite. */
const AREAS: { id: Area; label: string; icon: string; page(id: string | undefined): React.ReactNode; side?: React.ComponentType }[] = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox', page: () => <InboxPage /> },
  { id: 'backlog', label: 'Backlog', icon: 'project', page: () => <Board />, side: BacklogTree },
  { id: 'spezifikation', label: t('Spezifikation', 'Specification'), icon: 'book', page: (id) => <SpecificationPage id={id ?? null} />, side: SpecificationTree },
  { id: 'laeufe', label: t('Läufe', 'Runs'), icon: 'run-all', page: (id) => (id ? <RunPage key={id} id={id} /> : <RunList />), side: RunTree },
  { id: 'pull-requests', label: 'Pull Requests', icon: 'git-pull-request', page: (id) => (id ? <PullRequestPage key={id} number={Number(id)} /> : <PullRequestList />), side: PullRequestTree },
  { id: 'git', label: 'Git', icon: 'source-control', page: (id) => (id ? <CommitPage key={id} hash={id} /> : <GitPage />) },
  { id: 'pipelines', label: 'Pipelines', icon: 'type-hierarchy', page: (id) => <PipelinesPage id={id ?? null} />, side: PipelineTree },
  { id: 'harness', label: 'Harness', icon: 'robot', page: (id) => <HarnessPage id={id ?? null} />, side: HarnessTree },
];

function Editor() {
  const { path } = useWorkbench();
  const [area, id] = path.split('/').map(decodeURIComponent);
  if (area === 'tickets') return <TicketPage number={Number(id)} />;
  if (area === 'modelle') return <ModelsPage />;
  if (area === 'notiz' && id) return <NotePage id={id} />;
  return AREAS.find((entry) => entry.id === areaOf(path))!.page(id);
}

function useTabInfo() {
  const { pages, overview, runs, pulls } = useShared();
  return (path: string): { icon: string; label: string; detail: string } => {
    const [area, id] = path.split('/');
    if (area === 'spezifikation') return id ? { icon: 'markdown', label: id, detail: pages?.find((page) => page.id === id)?.title ?? '' } : { icon: 'book', label: t('Spezifikation', 'Specification'), detail: '' };
    if (area === 'tickets') {
      const ticket = overview?.tickets.find((entry) => entry.number === Number(id));
      return { icon: TYPE_ICON[ticket?.type ?? ''] ?? 'issues', label: `#${id}`, detail: ticket ? plainTitle(ticket.title) : '' };
    }
    if (area === 'pull-requests' && id) {
      const pull = pulls?.find((entry) => entry.number === Number(id));
      return { icon: pull ? pullIcon(pull) : 'git-pull-request', label: `PR #${id}`, detail: pull?.title ?? '' };
    }
    if (area === 'laeufe') {
      const run = runs?.find((entry) => entry.id === id);
      return { icon: 'run-all', label: id ? `Run${run ? ` #${run.feature.number}` : ''}` : t('Läufe', 'Runs'), detail: run ? plainTitle(run.feature.title) : '' };
    }
    if (area === 'modelle') return { icon: 'sparkle', label: t('Modelle', 'Models'), detail: '' };
    if (area === 'notiz') return { icon: 'note', label: t('Notiz', 'Note'), detail: '' };
    if (area === 'git' && id) return { icon: 'git-commit', label: id.slice(0, 7), detail: '' };
    if (area === 'harness' && id) return { icon: 'robot', label: harnessLabel(decodeURIComponent(id)), detail: '' };
    const known = AREAS.find((entry) => entry.id === area && area !== 'backlog');
    return { icon: known?.icon ?? 'project', label: known?.label ?? 'Board', detail: id ?? '' };
  };
}

function Tabs() {
  const { tabs, path, closeTab, pin } = useWorkbench();
  const info = useTabInfo();
  return (
    <nav className="tabs" aria-label={t('Geöffnet', 'Open editors')}><ul>{tabs.map((tab) => {
      const { icon, label, detail } = info(tab.path);
      return (
        <li key={tab.path} data-active={tab.path === path || undefined} data-preview={tab.vorschau || undefined}>
          <a href={`#/${tab.path}`} aria-current={tab.path === path ? 'page' : undefined} title={tab.vorschau ? `${label} ${detail} (${t('Vorschau, Doppelklick heftet an', 'Preview, double-click to keep open')})` : `${label} ${detail}`} onDoubleClick={() => pin(tab.path)} onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); closeTab(tab.path); } }}><Icon name={icon} /><span>{label}</span> <span className="tab-detail">{detail}</span></a>
          <IconButton icon="close" label={t(`${label} schließen`, `Close ${label}`)} onClick={() => closeTab(tab.path)} />
        </li>
      );
    })}</ul></nav>
  );
}

function Workbench() {
  const { overview, runs, connected, error } = useShared();
  const { view, show, layout, setLayout, path } = useWorkbench();
  const { conversation } = useChat();
  const scheme = useScheme();
  const { error: failed, perform } = useAction();
  const [searching, setSearching] = useState(false);
  useOpenDraftedNote();
  const waiting = runs?.filter((run) => run.waiting.length) ?? [];
  const undecided = overview?.tickets.filter(inInbox).length ?? 0;
  const problems = overview ? overview.notices.length + overview.checkout.problems.length + (overview.runtime.problem ? 1 : 0) : 0;
  const area = AREAS.find((entry) => entry.id === view)!;
  const Side = layout.sideOpen ? area.side : undefined;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'p' && !event.shiftKey) setSearching(true);
      else if (key === 'b') setLayout(event.altKey ? { chatOpen: !layout.chatOpen } : { sideOpen: !layout.sideOpen });
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layout, setLayout]);

  return (
    <div className="workbench" data-side={Side !== undefined || undefined} data-chat={layout.chatOpen || undefined} style={{ '--side': `${layout.side}px`, '--chat': `${layout.chat}px` } as React.CSSProperties}>
      <a className="skip" href="#inhalt" onClick={(event) => { event.preventDefault(); document.getElementById('inhalt')?.focus(); }}>{t('Zum Inhalt', 'Skip to content')}</a>
      <header className="titlebar">
        <img src="/favicon.svg" alt="" width="18" height="18" /><strong>Software Factory</strong>
        <button type="button" className="command" onClick={() => setSearching(true)}><Icon name="search" /><span>{overview?.repository ?? 'Software Factory'}</span><kbd>{t('Strg P', 'Ctrl P')}</kbd></button>
        <span className="title-actions">
          <button type="button" className="icon language" title={t('Auf Englisch umstellen: Oberfläche, Antworten der KI und Commits', 'Switch to German: interface, AI answers and commits')} onClick={() => {
            const next = language === 'de' ? 'en' : 'de';
            void perform(async () => { await api.setLanguage(next); applyLanguage(next); });
          }}><span aria-hidden="true">{language.toUpperCase()}</span><span className="sr">{t('Oberfläche auf Englisch umstellen', 'Switch the interface to German')}</span></button>
          <IconButton icon="color-mode" label={scheme === 'dark' ? t('Helle Farben', 'Light colors') : t('Dunkle Farben', 'Dark colors')} onClick={toggleScheme} />
          <IconButton icon={layout.sideOpen ? 'layout-sidebar-left' : 'layout-sidebar-left-off'} label={t('Seitenleiste ein- oder ausblenden', 'Toggle side bar')} aria-pressed={layout.sideOpen} onClick={() => setLayout({ sideOpen: !layout.sideOpen })} />
          <IconButton icon={layout.chatOpen ? 'layout-sidebar-right' : 'layout-sidebar-right-off'} label={t('Chat ein- oder ausblenden', 'Toggle chat')} aria-pressed={layout.chatOpen} onClick={() => setLayout({ chatOpen: !layout.chatOpen })} />
        </span>
      </header>

      <nav className="activity" aria-label={t('Hauptbereiche', 'Main areas')}>{AREAS.map((entry) => (
        <button key={entry.id} type="button" aria-current={view === entry.id ? 'page' : undefined} title={entry.label} onClick={() => show(entry.id)}><Icon name={entry.icon} /><span className="sr">{entry.label}</span>{entry.id === 'laeufe' && waiting.length > 0 && <span className="badge"><span aria-hidden="true">{waiting.length}</span><span className="sr">{t(`, ${waiting.length} offene Rückfragen`, `, ${waiting.length} open questions`)}</span></span>}{entry.id === 'inbox' && undecided > 0 && <span className="badge"><span aria-hidden="true">{undecided}</span><span className="sr">{t(`, ${undecided} offen`, `, ${undecided} undecided`)}</span></span>}</button>
      ))}</nav>

      {Side && (
        <section className="side" aria-label={area.label}>
          <header className="pane-head"><h2>{area.label}</h2></header>
          <div className="side-body"><Side /></div>
          <Sash label={t('Breite der Seitenleiste', 'Side bar width')} side="links" value={layout.side} min={200} max={480} onChange={(side) => setLayout({ side })} />
        </section>
      )}

      <main className="editor">
        <Tabs />
        {!connected && <p className="strip" role="alert">{t('Die Verbindung zum lokalen Server ist unterbrochen. Sie wird automatisch neu aufgebaut.', 'The connection to the local server was lost. It will be restored automatically.')}</p>}
        {(error ?? failed) && <p className="strip" role="alert">{error ?? failed}</p>}
        <div id="inhalt" key={path} className="editor-body" tabIndex={-1}><Editor /></div>
      </main>

      {layout.chatOpen && <div className="chat-slot"><Sash label={t('Breite des Chats', 'Chat width')} side="rechts" value={layout.chat} min={320} max={900} onChange={(chat) => setLayout({ chat })} /><ChatPanel /></div>}

      <footer className="statusbar" aria-label="Status">
        {overview?.demo && <span className="remote" title={t('GitHub und KI sind ersetzt. Git, Commits und Testläufe sind echt, liegen aber in einem Temp-Ordner.', 'GitHub and the AI are simulated. Git, commits and test runs are real, but live in a temp folder.')}>Demo</span>}
        {overview && <span title={t('Stand des lokalen Checkouts', 'State of the local checkout')}><Icon name="git-commit" /> {overview.checkout.commit.slice(0, 7)}</span>}
        {problems > 0 && <a href="#/backlog"><Icon name="warning" /> {problems} {problems === 1 ? t('Hinweis', 'notice') : t('Hinweise', 'notices')}</a>}
        {waiting.map((run) => <button key={run.id} type="button" className="attention" onClick={() => open(`laeufe/${run.id}`)}><Icon name="bell-dot" /> {t(`#${run.feature.number} wartet auf dich`, `#${run.feature.number} is waiting for you`)}</button>)}
        <span className="push">{conversation?.status === 'antwortet' && <><Icon name="loading" spin /> {t('KI antwortet', 'AI is answering')}</>}</span>
        {overview && <a href="#/modelle" title={t('Modelle verwalten', 'Manage models')}><Icon name="sparkle" /> {overview.chat.name ?? t('KI nicht verfügbar', 'AI unavailable')}</a>}
        {overview && <span><Icon name="github" /> {overview.login}</span>}
      </footer>
      {searching && <QuickOpen onClose={() => setSearching(false)} />}
    </div>
  );
}
