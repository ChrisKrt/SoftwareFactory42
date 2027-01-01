import { useCallback, useState } from 'react';
import type { Commit, CommitFile, History } from '../../server/history.ts';
import { api, useShared } from './api.ts';
import { locale, t } from './i18n.ts';
import { layoutCommits } from './lanes.ts';
import type { GraphRow } from './lanes.ts';
import { Code, Markdown } from './markdown.tsx';
import { Icon } from './ui.tsx';
import { useLoad } from './use-load.ts';

const ROW = 38;
const LANE = 16;
const x = (column: number) => LANE / 2 + 4 + column * LANE;

/** `feat(#12): Titel` in seine Teile. Andere Betreffzeilen bleiben, wie sie sind. */
export function splitSubject(subject: string): { type: string | null; ticket: number | null; title: string } {
  const match = /^([A-Za-z]+)(?:\(#(\d+)\)|\([^)]*\))?!?: (.+)$/.exec(subject);
  return match ? { type: match[1]!, ticket: match[2] ? Number(match[2]) : null, title: match[3]! } : { type: null, ticket: null, title: subject };
}

const TASK = /^\s*(?:[-*]\s+)?task\(#([\d.]+)\):\s*(.+)$/;
/** Trennt die Tasks des Implementierungsagenten von der Beschreibung. */
export function splitBody(body: string): { text: string; tasks: { id: string; title: string }[] } {
  const tasks: { id: string; title: string }[] = [];
  const rest = body.split('\n').filter((line) => {
    const match = TASK.exec(line);
    if (match) tasks.push({ id: match[1]!, title: match[2]! });
    return !match;
  });
  return { text: rest.join('\n').trim(), tasks };
}

const CommitType = ({ type }: { type: string | null }) => (type ? <span className="commit-type" data-type={type.toLowerCase()}>{type}</span> : null);

function Graph({ row, width, head }: { row: GraphRow; width: number; head: boolean }) {
  const middle = ROW / 2;
  const curve = (from: number, to: number, top: number, bottom: number) => (from === to ? `M${x(from)} ${top}V${bottom}` : `M${x(from)} ${top}C${x(from)} ${(top + bottom) / 2} ${x(to)} ${(top + bottom) / 2} ${x(to)} ${bottom}`);
  return (
    <svg className="commit-graph" width={x(width - 1) + LANE / 2 + 4} height={ROW} aria-hidden="true">
      {row.above.map(({ from, to }) => <path key={`a${from}`} data-lane={from % 4} d={curve(from, to, 0, middle)} />)}
      {row.below.map(({ from, to }) => <path key={`b${from}-${to}`} data-lane={to % 4} d={curve(from, to, middle, ROW)} />)}
      <circle data-lane={row.column % 4} data-head={head || undefined} cx={x(row.column)} cy={middle} r={head ? 5.5 : 4.5} />
    </svg>
  );
}

/** Führt zum Ticket im Dashboard, sonst zu GitHub. */
function TicketLink({ number }: { number: number }) {
  const { overview } = useShared();
  if (overview?.tickets.some((ticket) => ticket.number === number)) return <a href={`#/tickets/${number}`}>#{number}</a>;
  return overview && !overview.demo ? <a href={`https://github.com/${overview.repository}/issues/${number}`} target="_blank" rel="noreferrer">#{number}</a> : <span>#{number}</span>;
}

const STEP = 100;

export function GitPage() {
  const [limit, setLimit] = useState(STEP);
  const { data, error, reload } = useLoad(useCallback(() => api.history(limit), [limit]));
  if (!data) return <div className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="empty">{t('Wird geladen …', 'Loading …')}</p>}</div>;
  const { rows, width } = layoutCommits(data.commits);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  return (
    <div className="page wide git-page">
      <div className="bar">
        <h1><Icon name="git-branch" /> {data.branch}</h1>
        <span className="small">{t(`${data.total} Commits`, `${data.total} ${data.total === 1 ? 'commit' : 'commits'}`)}</span>
        <button type="button" onClick={reload}><Icon name="refresh" /> {t('Aktualisieren', 'Refresh')}</button>
      </div>
      <Distance history={data} />
      {error && <p className="error" role="alert">{error}</p>}
      <ol className="commits" aria-label={t(`Commits auf ${data.branch}`, `Commits on ${data.branch}`)}>{data.commits.map((commit, index) => {
        const { type, ticket, title } = splitSubject(commit.subject);
        const date = new Date(commit.date);
        return (
          <li key={commit.hash}>
            <Graph row={rows[index]!} width={width} head={index === 0} />
            <CommitType type={type} />
            <span className="commit-title">{ticket && <TicketLink number={ticket} />}<a href={`#/git/${commit.hash}`} title={commit.subject}>{title}</a>{index === 0 && <span className="ref"><Icon name="git-branch" />{data.branch}</span>}{commit.hash === data.remote && <span className="ref"><Icon name="github" />origin/main</span>}</span>
            <span className="commit-author">{commit.author}</span>
            <time dateTime={commit.date}>{day.format(date)} <span>{time.format(date)}</span></time>
            <code>{commit.hash.slice(0, 7)}</code>
          </li>
        );
      })}</ol>
      {data.commits.length < data.total && <button type="button" className="more" onClick={() => setLimit(limit + STEP)}>{t('Ältere Commits laden', 'Load older commits')}</button>}
    </div>
  );
}

function Distance({ history: { remote, ahead, behind } }: { history: History }) {
  if (remote === null) return <p className="small"><Icon name="cloud-offline" /> {t('GitHub ist nicht erreichbar. Du siehst den lokalen Stand.', 'GitHub is not reachable. This is the local state.')}</p>;
  if (behind === 0 && ahead === 0) return <p className="small in-sync"><Icon name="check" /> {t('Auf dem Stand von GitHub', 'Up to date with GitHub')}</p>;
  return (
    <p className="notices">
      {behind !== 0 && <>{behind === null ? t('Auf GitHub gibt es neuere Commits.', 'GitHub has newer commits.') : t(`Auf GitHub ${behind === 1 ? 'ist 1 Commit' : `sind ${behind} Commits`} mehr.`, `GitHub is ${behind} ${behind === 1 ? 'commit' : 'commits'} ahead.`)} {t('Hole sie mit', 'Get them with')} <code>git pull</code>. </>}
      {ahead > 0 && t(`${ahead === 1 ? '1 lokaler Commit fehlt' : `${ahead} lokale Commits fehlen`} auf GitHub.`, `${ahead} local ${ahead === 1 ? 'commit is' : 'commits are'} missing on GitHub.`)}
    </p>
  );
}

export function CommitPage({ hash }: { hash: string }) {
  const { data, error } = useLoad(useCallback(() => api.commit(hash), [hash]));
  const { overview } = useShared();
  if (!data) return <div className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="empty">{t('Wird geladen …', 'Loading …')}</p>}</div>;
  const { type, ticket, title } = splitSubject(data.subject);
  const { text, tasks } = splitBody(data.body);
  const added = data.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
  const deleted = data.files.reduce((sum, file) => sum + (file.deleted ?? 0), 0);
  return (
    <div className="page commit-page">
      <p className="kicker"><a href="#/git">Git</a> <Icon name="chevron-right" /> <code>{data.hash.slice(0, 7)}</code></p>
      <h1>{title}</h1>
      <p className="commit-meta"><CommitType type={type} />{ticket && <TicketLink number={ticket} />}<span>{data.author}</span><time dateTime={data.date}>{new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(data.date))}</time>
        {overview && !overview.demo && <a href={`https://github.com/${overview.repository}/commit/${data.hash}`} target="_blank" rel="noreferrer"><Icon name="github" /> {t('Auf GitHub', 'On GitHub')}</a>}</p>
      {text && <Markdown text={text} />}
      {tasks.length > 0 && <section className="panel"><h2>Tasks</h2><ul className="tasks">{tasks.map((task) => <li key={task.id}><Icon name="check" />{/^\d+$/.test(task.id) ? <TicketLink number={Number(task.id)} /> : <span className="row-id">#{task.id}</span>}{task.title}</li>)}</ul></section>}
      {data.trailers.length > 0 && <p className="small trailers">{data.trailers.map((line) => <span key={line}>{line}</span>)}</p>}
      <Parents parents={data.parents} />
      <section className="files" aria-label={t('Geänderte Dateien', 'Changed files')}>
        <h2>{t(`${data.files.length} ${data.files.length === 1 ? 'Datei' : 'Dateien'} geändert`, `${data.files.length} ${data.files.length === 1 ? 'file' : 'files'} changed`)} <Changes added={added} deleted={deleted} /></h2>
        {data.files.map((file) => <FileChange key={file.path} file={file} />)}
      </section>
    </div>
  );
}

function Parents({ parents }: { parents: Commit['parents'] }) {
  if (parents.length === 0) return <p className="small">{t('Erster Commit', 'First commit')}</p>;
  return <p className="small">{parents.length > 1 ? t('Führt zusammen:', 'Merges:') : t('Davor:', 'Previous:')} {parents.map((hash) => <a key={hash} className="parent" href={`#/git/${hash}`}><code>{hash.slice(0, 7)}</code></a>)}</p>;
}

const Changes = ({ added, deleted }: { added: number; deleted: number }) => <span className="changes"><span className="sr">{t(`${added} Zeilen neu, ${deleted} entfernt`, `${added} lines added, ${deleted} removed`)}</span><span aria-hidden="true" data-sign="+">+{added}</span><span aria-hidden="true" data-sign="-">−{deleted}</span></span>;

function FileChange({ file }: { file: CommitFile }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="row"><Icon name="chevron-right" /><span className="row-text">{file.path}</span>{file.added === null ? <span className="count">{t('Binärdatei', 'Binary file')}</span> : <Changes added={file.added} deleted={file.deleted ?? 0} />}</summary>
      {/* Erst beim Aufklappen: Ein Commit kann Hunderte Dateien ändern. */}
      {open && (file.patch ? <Code source={file.patch} language="diff" /> : <p className="empty">{file.patch === null ? t('Zu groß für die Anzeige. Auf GitHub ist die Änderung vollständig.', 'Too large to show here. GitHub has the full change.') : t('Keine Textänderung', 'No text change')}</p>)}
    </details>
  );
}
