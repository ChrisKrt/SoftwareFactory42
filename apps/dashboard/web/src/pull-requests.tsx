import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { linesLabel } from '@factory/workflow/patch';
import type { DiffLines } from '@factory/workflow/patch';
import type { MergeBlocker, PullComment, PullDetail, PullReview, PullSummary, PullThread, ReviewInput } from '../../server/pull-requests.ts';
import { api, useAction, useShared } from './api.ts';
import { DraftCard, FileDiff, isLost } from './diff-view.tsx';
import type { DraftComment } from './diff-view.tsx';
import { Changes, CommitType, splitSubject } from './git.tsx';
import { locale, t } from './i18n.ts';
import { Markdown, TicketLink } from './markdown.tsx';
import { Dialog, Icon } from './ui.tsx';
import { useLoad } from './use-load.ts';
import { useWorkbench } from './workbench.tsx';

const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
const STATES = { offen: t('offen', 'open'), gemergt: t('gemergt', 'merged'), geschlossen: t('geschlossen', 'closed') };
const CHECKS = { läuft: t('läuft', 'running'), bestanden: t('bestanden', 'passed'), fehlgeschlagen: t('fehlgeschlagen', 'failed'), neutral: t('übersprungen', 'skipped'), ausstehend: t('noch nicht gemeldet', 'not reported yet') };
const CHECK_ICONS = { läuft: 'sync', bestanden: 'pass', fehlgeschlagen: 'error', neutral: 'circle-slash', ausstehend: 'clock' };
const REVIEWS: Record<PullReview['state'], string> = { freigabe: t('hat freigegeben', 'approved'), änderungen: t('verlangt Änderungen', 'requested changes'), kommentar: t('hat kommentiert', 'commented'), verworfen: t('hatte geprüft, das Review gilt nicht mehr', 'had reviewed; the review no longer counts') };

export const pullIcon = (pull: PullSummary): string => (pull.state === 'gemergt' ? 'git-merge' : pull.state === 'geschlossen' ? 'git-pull-request-closed' : pull.draft ? 'git-pull-request-draft' : 'git-pull-request');
const PullIcon = ({ pull }: { pull: PullSummary }) => <span className="pull-state" data-state={pull.state}><Icon name={pullIcon(pull)} /></span>;

const groups = (pulls: PullSummary[]) => [
  { title: t('Offen', 'Open'), entries: pulls.filter((pull) => pull.state === 'offen'), empty: t('Kein offener Pull Request', 'No open pull request') },
  { title: t('Zuletzt erledigt', 'Recently closed'), entries: pulls.filter((pull) => pull.state !== 'offen'), empty: t('Noch keiner', 'None yet') },
];

export function PullRequestTree() {
  const { pulls } = useShared();
  const { path } = useWorkbench();
  if (!pulls) return <p className="empty">{t('Wird geladen …', 'Loading …')}</p>;
  return (
    <nav className="tree" aria-label="Pull Requests">{groups(pulls).map(({ title, entries, empty }) => (
      <details key={title} open>
        <summary className="row group"><Icon name="chevron-right" />{title}<span className="count">{entries.length}</span></summary>
        {entries.length ? <ul>{entries.map((pull) => <li key={pull.number}><a className="row" href={`#/pull-requests/${pull.number}`} aria-current={path === `pull-requests/${pull.number}` ? 'page' : undefined} title={pull.title}><PullIcon pull={pull} /><span className="row-id">#{pull.number}</span><span className="row-text">{pull.title}</span><span className="sr">{STATES[pull.state]}</span></a></li>)}</ul> : <p className="empty">{empty}</p>}
      </details>
    ))}</nav>
  );
}

export function PullRequestList() {
  const { pulls } = useShared();
  return (
    <div className="page">
      <h1>Pull Requests</h1>
      <p className="lead">{t('Öffne einen Pull Request, um die Änderungen zu prüfen, mit der KI zu besprechen, freizugeben und zu mergen.', 'Open a pull request to review the changes, discuss them with the AI, approve and merge.')}</p>
      {!pulls ? <p className="empty">{t('Wird geladen …', 'Loading …')}</p> : groups(pulls).map(({ title, entries, empty }) => (
        <section key={title} className="stack" aria-label={title}>
          <h2>{title}</h2>
          {entries.length ? <ul className="runs">{entries.map((pull) => (
            <li key={pull.number}><a href={`#/pull-requests/${pull.number}`}><strong><PullIcon pull={pull} /> #{pull.number} {pull.title}</strong><StatePill pull={pull} /><span>{pull.author} · {day.format(new Date(pull.updatedAt))}</span></a></li>
          ))}</ul> : <p className="small">{empty}</p>}
        </section>
      ))}
    </div>
  );
}

const StatePill = ({ pull }: { pull: PullSummary }) => <span className="pill" data-pull={pull.state}>{pull.draft && pull.state === 'offen' ? t('Entwurf', 'draft') : STATES[pull.state]}</span>;

interface Draft { body: string; comments: DraftComment[] }
const EMPTY: Draft = { body: '', comments: [] };

/** Ein angefangenes Review überlebt Reiterwechsel und Neuladen. Zu GitHub geht es erst beim Abgeben. */
function useReviewDraft(number: number): [Draft, (change: (draft: Draft) => Draft) => void] {
  const { overview } = useShared();
  // Die Demo soll keine Entwürfe für echte Pull Requests mit derselben Nummer hinterlassen.
  const key = overview && `factory.review.${overview.repository}.${number}`;
  const [draft, setDraft] = useState<Draft>(EMPTY);
  useEffect(() => {
    if (!key) return;
    try { setDraft({ ...EMPTY, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as Draft) }); } catch { setDraft(EMPTY); }
  }, [key]);
  const update = useCallback((change: (draft: Draft) => Draft) => setDraft((current) => {
    const next = change(current);
    if (key) { if (next.body || next.comments.length) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key); }
    return next;
  }), [key]);
  return [draft, update];
}

export function PullRequestPage({ number }: { number: number }) {
  const { data, error, reload } = useLoad(useCallback(() => api.pullRequestDetail(number), [number]));
  const [shown, setShown] = useState<PullDetail | null>(null);
  // Kommen Commits dazu, bleibt der gelesene Stand stehen. Sonst gälte eine Freigabe für Ungelesenes.
  const pull = data && (!shown || shown.head === data.head) ? data : shown;
  useEffect(() => { if (pull && pull !== shown) setShown(pull); }, [pull, shown]);
  const { showPull } = useWorkbench();
  const head = pull?.head;
  useEffect(() => {
    if (!head) return undefined;
    showPull({ number, head });
    return () => showPull(null);
  }, [number, head, showPull]);
  const waiting = data?.state === 'offen' && (data.rebaseable === null || data.checks.some((check) => check.state === 'läuft' || check.state === 'ausstehend'));
  useEffect(() => {
    if (data?.state !== 'offen') return undefined;
    const timer = setInterval(() => { if (!document.hidden) reload(); }, waiting ? 10_000 : 30_000);
    return () => clearInterval(timer);
  }, [data?.state, waiting, reload]);
  if (!pull) return <div className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="empty">{t('Pull Request wird geladen …', 'Loading pull request …')}</p>}</div>;
  const outdated = data !== null && data.head !== pull.head;
  return <PullRequestView pull={pull} error={error} outdated={outdated} onShowNew={() => setShown(data)} reload={reload} />;
}

function PullRequestView({ pull, error, outdated, onShowNew, reload }: { pull: PullDetail; error: string | null; outdated: boolean; onShowNew(): void; reload(): void }) {
  const { reload: reloadShared } = useShared();
  const { diffSelection, selectDiff, setLayout } = useWorkbench();
  const [view, setView] = useState<'übersicht' | 'änderungen'>('übersicht');
  const [dialog, setDialog] = useState<'review' | 'merge' | null>(null);
  const [draft, setDraft] = useReviewDraft(pull.number);
  const { number } = pull;
  const open = pull.state === 'offen';
  const selection = diffSelection?.number === number ? diffSelection.lines : null;
  useEffect(() => () => selectDiff(null), [selectDiff]);

  const onSelect = useCallback((lines: DiffLines | null) => selectDiff(lines && { number, lines }), [number, selectDiff]);
  const onDraft = useCallback((comment: DraftComment) => { setDraft((current) => ({ ...current, comments: [...current.comments, comment] })); selectDiff(null); }, [setDraft, selectDiff]);
  const onRemoveDraft = useCallback((comment: DraftComment) => setDraft((current) => ({ ...current, comments: current.comments.filter((entry) => entry !== comment) })), [setDraft]);
  const onDiscuss = useCallback(() => { setLayout({ chatOpen: true }); setTimeout(() => document.getElementById('chat-eingabe')?.focus()); }, [setLayout]);
  const renderThread = useCallback((thread: PullThread) => <Thread number={number} thread={thread} onReplied={reload} />, [number, reload]);
  const byFile = useMemo(() => new Map(pull.files.map((file) => [file.path, { threads: pull.threads.filter((thread) => thread.path === file.path), drafts: draft.comments.filter((entry) => entry.lines.path === file.path) }])), [pull.files, pull.threads, draft.comments]);
  const finished = () => { setDialog(null); reload(); void reloadShared(); };
  const sum = (key: 'added' | 'deleted') => pull.files.reduce((total, file) => total + file[key], 0);

  return (
    <>
      <div className="crumbs">
        <nav aria-label={t('Pfad', 'Path')}><a href="#/pull-requests">Pull Requests</a><Icon name="chevron-right" /><span>#{number}</span></nav>
        <StatePill pull={pull} />
        <div className="segments" role="group" aria-label={t('Darstellung', 'Display')}>
          <button type="button" aria-pressed={view === 'übersicht'} onClick={() => setView('übersicht')}>{t('Übersicht', 'Overview')}</button>
          <button type="button" aria-pressed={view === 'änderungen'} onClick={() => setView('änderungen')}>{t('Änderungen', 'Changes')} {pull.files.length}</button>
        </div>
        {open && <button type="button" className="primary" disabled={outdated} onClick={() => setDialog('review')}><Icon name="git-pull-request-reviewer" /> Review{draft.comments.length > 0 && ` (${draft.comments.length})`}</button>}
      </div>
      <div className="page wide pull-page">
        {error && <p className="error" role="alert">{error}</p>}
        {outdated && <div className="notices bar" role="status"><span>{t('Es gibt neue Commits. Du siehst noch den Stand davor.', 'There are new commits. You still see the previous version.')}</span><button type="button" onClick={onShowNew}><Icon name="refresh" /> {t('Neuen Stand ansehen', 'Show new version')}</button></div>}
        <h1>{pull.title}</h1>
        <p className="commit-meta"><span><PullIcon pull={pull} /> {pull.author}{pull.bot && <> <span className="pill">{t('Agent oder App', 'Agent or app')}</span></>}</span><code>{pull.branch} → {pull.base}</code><Changes added={sum('added')} deleted={sum('deleted')} /><a href={pull.url} target="_blank" rel="noreferrer"><Icon name="github" /> {t('Auf GitHub', 'On GitHub')}</a></p>
        {view === 'übersicht' ? (
          <div className="pull-columns">
            <div className="stack">
              <section aria-label={t('Beschreibung', 'Description')}>{pull.body.trim() ? <Markdown text={pull.body} github /> : <p className="empty">{t('Ohne Beschreibung', 'No description')}</p>}</section>
              <Talk pull={pull} renderThread={renderThread} />
            </div>
            <div className="stack">
              <MergePanel pull={pull} disabled={outdated} onMerge={() => setDialog('merge')} />
              <section className="panel" aria-label="Commits"><h2>Commits</h2><Commits pull={pull} /></section>
            </div>
          </div>
        ) : (
          <section className="files" aria-label={t('Geänderte Dateien', 'Changed files')}>
            <p className="small">{t('Markiere Text oder klicke auf Zeilennummern (mit Umschalt für mehrere), um Zeilen zu kommentieren. Die Markierung geht automatisch mit in den Chat.', 'Select text or click line numbers (with Shift for several) to comment on lines. The selection is automatically part of the chat.')}</p>
            {pull.files.map((file, index) => (
              <FileDiff key={file.path} file={file} open={index < 20 && file.added + file.deleted <= 400} threads={byFile.get(file.path)!.threads} drafts={byFile.get(file.path)!.drafts} selection={selection?.path === file.path ? selection : null}
                onSelect={onSelect} onDraft={open ? onDraft : null} onRemoveDraft={onRemoveDraft} onDiscuss={onDiscuss} renderThread={renderThread} />
            ))}
          </section>
        )}
      </div>
      {dialog === 'review' && <ReviewDialog pull={pull} draft={draft} setDraft={setDraft} onRemoveDraft={onRemoveDraft} onClose={() => setDialog(null)} onDone={() => { setDraft(() => EMPTY); finished(); }} />}
      {dialog === 'merge' && <MergeDialog pull={pull} onClose={() => setDialog(null)} onDone={finished} />}
    </>
  );
}

function Commits({ pull }: { pull: PullDetail }) {
  return <ul className="pull-commits">{pull.commits.map((commit) => {
    const { type, ticket, title } = splitSubject(commit.subject);
    return <li key={commit.hash}><CommitType type={type} />{ticket && <TicketLink number={ticket} />}<span>{title}</span></li>;
  })}</ul>;
}

function Remark({ entry, children }: { entry: PullComment; children?: React.ReactNode }) {
  return (
    <div className="remark">
      <p className="author"><Icon name="account" /><strong>{entry.author}</strong><span>{children}</span><time dateTime={entry.at}>{day.format(new Date(entry.at))}</time></p>
      {entry.body && <Markdown text={entry.body} github />}
    </div>
  );
}

function Thread({ number, thread, onReplied }: { number: number; thread: PullThread; onReplied(): void }) {
  const [text, setText] = useState<string | null>(null);
  const { busy, error, perform } = useAction();
  return (
    <div className="thread">
      <Remark entry={thread}>{thread.path}{thread.lines ? `:${linesLabel(thread.lines)}` : t(' (früherer Stand)', ' (earlier version)')}</Remark>
      {thread.replies.map((reply) => <Remark key={reply.id} entry={reply} />)}
      {text === null ? <button type="button" onClick={() => setText('')}><Icon name="reply" /> {t('Antworten', 'Reply')}</button> : (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void perform(() => api.replyToComment(number, thread.id, text)).then((ok) => { if (ok) { setText(null); onReplied(); } }); }}>
          <label>{t('Antwort', 'Reply')}<textarea autoFocus rows={3} value={text} onChange={(event) => setText(event.target.value)} /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <footer><button type="submit" className="primary" disabled={busy || !text.trim()}>{t('Auf GitHub antworten', 'Reply on GitHub')}</button><button type="button" onClick={() => setText(null)}>{t('Abbrechen', 'Cancel')}</button></footer>
        </form>
      )}
    </div>
  );
}

function Talk({ pull, renderThread }: { pull: PullDetail; renderThread(thread: PullThread): React.ReactNode }) {
  const entries = [
    ...pull.comments.map((entry) => ({ at: entry.at, key: `k${entry.id}`, node: <Remark entry={entry}>{REVIEWS.kommentar}</Remark> })),
    // Ein Review nur mit Zeilenkommentaren hat keinen eigenen Text.
    ...pull.reviews.filter((entry) => entry.body || entry.state !== 'kommentar').map((entry, index) => ({ at: entry.at, key: `r${index}`, node: <Remark entry={{ ...entry, id: index }}>{REVIEWS[entry.state]}{entry.state === 'freigabe' && entry.commit !== pull.head && t(', aber einen früheren Stand', ', but an earlier version')}</Remark> })),
    ...pull.threads.map((entry) => ({ at: entry.at, key: `t${entry.id}`, node: renderThread(entry) })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <section className="stack" aria-label={t('Kommentare und Reviews', 'Comments and reviews')}>
      <h2>{t('Kommentare und Reviews', 'Comments and reviews')}</h2>
      {entries.length ? <ol className="stack">{entries.map(({ key, node }) => <li key={key}>{node}</li>)}</ol> : <p className="small">{t('Noch keine', 'None yet')}</p>}
    </section>
  );
}

function reason(blocker: MergeBlocker): string {
  switch (blocker.kind) {
    case 'checks': return t(`Pflicht-Checks noch nicht bestanden: ${blocker.names.join(', ')}`, `Required checks have not passed: ${blocker.names.join(', ')}`);
    case 'änderungen': return t(`${blocker.by.join(', ')} verlangt Änderungen`, `${blocker.by.join(', ')} requested changes`);
    case 'freigabe': return t('Deine Freigabe für den aktuellen Stand fehlt', 'Your approval of the current version is missing');
    case 'entwurf': return t('Der Pull Request ist noch ein Entwurf', 'The pull request is still a draft');
    case 'basis': return t('Er zielt nicht auf main', 'It does not target main');
    case 'konflikt': return t('Der Branch lässt sich nicht per Rebase einfügen. Er enthält Konflikte oder Merge-Commits.', 'The branch cannot be rebased. It has conflicts or merge commits.');
    case 'unbekannt': return t('GitHub prüft noch, ob sich der Branch einfügen lässt', 'GitHub is still checking whether the branch can be merged');
    case 'geschlossen': return t('Der Pull Request ist geschlossen', 'The pull request is closed');
  }
}

function MergePanel({ pull, disabled, onMerge }: { pull: PullDetail; disabled: boolean; onMerge(): void }) {
  const { way, blockers } = pull.merge;
  return (
    <section className="panel" aria-label={t('Stand und Merge', 'Status and merge')} data-way={way ?? undefined}>
      <h2>{t('Stand und Merge', 'Status and merge')}</h2>
      {pull.checks.length ? <ul className="checks">{pull.checks.map((check) => (
        <li key={`${check.name}${check.url}`} data-state={check.state}><Icon name={CHECK_ICONS[check.state]} spin={check.state === 'läuft'} />{check.url ? <a href={check.url} target="_blank" rel="noreferrer">{check.name}</a> : <span>{check.name}</span>}<span className="small">{CHECKS[check.state]}{check.required && t(', Pflicht', ', required')}</span></li>
      ))}</ul> : <p className="small">{t('Keine Checks gemeldet', 'No checks reported')}</p>}
      <p>{pull.approvedBy.length ? <><Icon name="pass" /> {t('Freigegeben von', 'Approved by')} {pull.approvedBy.join(', ')}</> : pull.own ? t('Das ist dein eigener Pull Request. GitHub lässt dich ihn nicht freigeben.', 'This is your own pull request. GitHub does not let you approve it.') : t('Noch keine Freigabe für diesen Stand', 'No approval for this version yet')}</p>
      {pull.state === 'gemergt' ? <p><Icon name="git-merge" /> {t('Gemergt. Hole den neuen Stand mit', 'Merged. Get the new state with')} <code>git pull</code>.</p> : pull.state === 'offen' && blockers.length > 0 && (
        <div className="hint"><strong>{t('Merge noch nicht möglich', 'Cannot be merged yet')}</strong><ul>{blockers.map((entry) => <li key={entry.kind}>{reason(entry)}</li>)}</ul></div>
      )}
      {way === 'freigegeben' && <button type="button" className="primary" disabled={disabled} onClick={onMerge}><Icon name="git-merge" /> {t('Per Rebase mergen …', 'Rebase and merge …')}</button>}
      {way === 'ausnahme' && (
        <>
          <p className="notices"><strong>{t('Ausnahme:', 'Exception:')}</strong> {t('Ohne Freigabe umgeht der Merge die Regel für main. Das ist nur für deine eigenen Pull Requests vorgesehen.', 'Without an approval the merge bypasses the rule for main. This is only intended for your own pull requests.')} (CON-002)</p>
          <button type="button" className="exception" disabled={disabled} onClick={onMerge}><Icon name="warning" /> {t('Ohne Freigabe mergen …', 'Merge without approval …')}</button>
        </>
      )}
    </section>
  );
}

function MergeDialog({ pull, onClose, onDone }: { pull: PullDetail; onClose(): void; onDone(): void }) {
  const { busy, error, perform } = useAction();
  const [confirmed, setConfirmed] = useState(false);
  const exception = pull.merge.way === 'ausnahme';
  return (
    <Dialog title={exception ? t('Ohne Freigabe mergen', 'Merge without approval') : t('Pull Request mergen', 'Merge pull request')} onClose={onClose}>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void perform(() => api.mergePullRequest(pull.number, pull.head, exception)).then((ok) => { if (ok) onDone(); }); }}>
        <p>{pull.commits.length === 1 ? t('Dieser Commit landet auf main:', 'This commit lands on main:') : t(`Diese ${pull.commits.length} Commits landen auf main:`, `These ${pull.commits.length} commits land on main:`)}</p>
        <Commits pull={pull} />
        {exception && <label className="check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>{t('Ich habe die Änderungen geprüft und umgehe bewusst die Freigabe.', 'I have reviewed the changes and deliberately bypass the approval.')}</span></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer><button type="submit" className={exception ? 'exception' : 'primary'} disabled={busy || pull.merge.way === null || (exception && !confirmed)}>{busy ? t('Wird gemergt …', 'Merging …') : exception ? t('Als Ausnahme mergen', 'Merge as exception') : t('Jetzt mergen', 'Merge now')}</button><button type="button" disabled={busy} onClick={onClose}>{t('Abbrechen', 'Cancel')}</button></footer>
      </form>
    </Dialog>
  );
}

function ReviewDialog({ pull, draft, setDraft, onRemoveDraft, onClose, onDone }: { pull: PullDetail; draft: Draft; setDraft(change: (draft: Draft) => Draft): void; onRemoveDraft(comment: DraftComment): void; onClose(): void; onDone(): void }) {
  const { busy, error, perform } = useAction();
  const sending = useRef(false);
  const lost = draft.comments.filter((entry) => isLost(entry, pull.files));
  const text = draft.body.trim();
  const submit = (event: ReviewInput['event']) => {
    if (sending.current) return;
    sending.current = true;
    void perform(() => api.reviewPullRequest(pull.number, { event, body: text, head: pull.head, comments: draft.comments })).then((ok) => { sending.current = false; if (ok) onDone(); });
  };
  return (
    <Dialog title={`Review #${pull.number}`} onClose={onClose}>
      <div className="stack">
        <label>{t('Kommentar', 'Comment')}<textarea rows={5} value={draft.body} onChange={(event) => setDraft((current) => ({ ...current, body: event.target.value }))} /></label>
        {draft.comments.map((entry, index) => <DraftCard key={index} draft={entry} lost={lost.includes(entry)} onRemove={() => onRemoveDraft(entry)} />)}
        <p className="small">{pull.own ? t('Deinen eigenen Pull Request kannst du nur kommentieren. So verlangt es GitHub.', 'You can only comment on your own pull request. GitHub requires this.') : t(`Das Review erscheint auf GitHub unter deinem Konto und gilt für den Stand ${pull.head.slice(0, 7)}.`, `The review appears on GitHub under your account and applies to version ${pull.head.slice(0, 7)}.`)}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          {!pull.own && <button type="button" className="primary" disabled={busy || lost.length > 0} onClick={() => submit('freigeben')}><Icon name="check" /> {t('Freigeben', 'Approve')}</button>}
          {!pull.own && <button type="button" disabled={busy || lost.length > 0 || !text} title={text ? undefined : t('Beschreibe zuerst, was sich ändern soll.', 'First describe what should change.')} onClick={() => submit('änderungen')}><Icon name="request-changes" /> {t('Änderungen verlangen', 'Request changes')}</button>}
          <button type="button" disabled={busy || lost.length > 0 || (!text && !draft.comments.length)} onClick={() => submit('kommentar')}><Icon name="comment" /> {t('Nur kommentieren', 'Comment only')}</button>
        </footer>
      </div>
    </Dialog>
  );
}
