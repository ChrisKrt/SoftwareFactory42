import { setTimeout as wait } from 'node:timers/promises';
import type { DiffLines, DiffPoint } from '@factory/workflow';
import type { FactoryConfig } from './config.ts';
import { GitHubApi, checkState, gh } from './github-api.ts';
import type { Gh, RawCheckRun } from './github-api.ts';
import type { PullCheck, PullComment, PullData, PullFile, PullRequestStore, PullReview, PullSummary, PullThread, ReviewInput } from './pull-requests.ts';

type RawUser = { login: string; type: string } | null;

interface RawPull {
  number: number;
  title: string;
  html_url: string;
  user: RawUser;
  state: string;
  draft?: boolean;
  merged_at: string | null;
  updated_at: string;
  head: { ref: string; sha: string };
  base: { ref: string };
}

interface RawDetail extends RawPull {
  body: string | null;
  mergeable: boolean | null;
  rebaseable?: boolean | null;
}

interface RawComment { id: number; user: RawUser; created_at: string; body: string | null }

interface RawLineComment extends RawComment {
  path: string;
  line?: number | null;
  side?: DiffPoint['side'];
  start_line?: number | null;
  start_side?: DiffPoint['side'] | null;
  in_reply_to_id?: number;
}

type RawRule =
  | { type: 'pull_request'; parameters: { required_approving_review_count: number } }
  | { type: 'required_status_checks'; parameters: { required_status_checks: { context: string; integration_id?: number | null }[] } }
  | { type: 'andere'; parameters?: never };

interface MergeResult {
  status: 'pending' | 'merged' | 'enqueued' | 'failed';
  details: { message: string; uuid?: string };
}

const WRITERS = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const REVIEW_STATES: Record<string, PullReview['state']> = { APPROVED: 'freigabe', CHANGES_REQUESTED: 'änderungen', COMMENTED: 'kommentar', DISMISSED: 'verworfen' };
const EVENTS = { freigeben: 'APPROVE', änderungen: 'REQUEST_CHANGES', kommentar: 'COMMENT' };
const FILE_KINDS: Record<string, PullFile['kind']> = { added: 'neu', removed: 'gelöscht', renamed: 'umbenannt' };

const nameOf = (user: RawUser) => user?.login ?? 'ghost';

const summary = (pull: RawPull): PullSummary => ({
  number: pull.number, title: pull.title, url: pull.html_url, author: nameOf(pull.user), bot: pull.user?.type === 'Bot',
  state: pull.merged_at ? 'gemergt' : pull.state === 'open' ? 'offen' : 'geschlossen',
  draft: pull.draft ?? false, branch: pull.head.ref, base: pull.base.ref, updatedAt: pull.updated_at,
});

const comment = (raw: RawComment): PullComment => ({ id: raw.id, author: nameOf(raw.user), at: raw.created_at, body: raw.body ?? '' });

function linesOf({ path, line, side = 'RIGHT', start_line, start_side }: RawLineComment): DiffLines | null {
  if (!line) return null;
  const to = { side, line };
  return { path, from: start_line ? { side: start_side ?? side, line: start_line } : to, to };
}

function threads(raw: RawLineComment[]): PullThread[] {
  const found = new Map<number, PullThread>();
  for (const entry of raw) {
    const parent = entry.in_reply_to_id === undefined ? undefined : found.get(entry.in_reply_to_id);
    if (parent) parent.replies.push(comment(entry));
    else found.set(entry.id, { ...comment(entry), path: entry.path, lines: linesOf(entry), replies: [] });
  }
  return [...found.values()];
}

/** Ein Pflicht-Check, den noch nichts gemeldet hat, steht als „ausstehend“ dabei. */
function checks(runs: RawCheckRun[], rules: RawRule[]): PullCheck[] {
  const required = rules.flatMap((rule) => (rule.type === 'required_status_checks' ? rule.parameters.required_status_checks : []));
  const expects = (run: RawCheckRun) => required.some((entry) => entry.context === run.name && (!entry.integration_id || entry.integration_id === run.app?.id));
  const reported = runs.map((run) => ({ name: run.name, state: checkState(run), url: run.html_url, required: expects(run) }));
  const names = [...new Set(required.map((entry) => entry.context))].filter((name) => !reported.some((check) => check.required && check.name === name));
  return [...reported, ...names.map((name) => ({ name, state: 'ausstehend' as const, url: null, required: true }))]
    .sort((a, b) => Number(b.required) - Number(a.required) || a.name.localeCompare(b.name));
}

export class GitHubPullRequests implements PullRequestStore {
  readonly #api: GitHubApi;
  readonly #repo: string;
  readonly #pause: number;

  constructor(config: FactoryConfig, run: Gh = gh, pause = 1000) {
    this.#api = new GitHubApi(run);
    this.#repo = `repos/${config.repository.owner}/${config.repository.name}`;
    this.#pause = pause;
  }

  /** Alle offenen und die zuletzt bearbeiteten erledigten. */
  async list(): Promise<PullSummary[]> {
    const [open, closed] = await Promise.all([
      this.#api.all<RawPull>(`${this.#repo}/pulls?state=open`),
      this.#api.get<RawPull[]>(`${this.#repo}/pulls?state=closed&sort=updated&direction=desc&per_page=30`),
    ]);
    return [...open, ...closed].map(summary);
  }

  async get(number: number): Promise<PullData> {
    const path = `${this.#repo}/pulls/${number}`;
    const pull = await this.#api.get<RawDetail>(path);
    const [files, commits, reviews, lineComments, comments, runs, rules] = await Promise.all([
      this.#api.all<{ filename: string; previous_filename?: string; status: string; additions: number; deletions: number; patch?: string }>(`${path}/files`),
      this.#api.all<{ sha: string; commit: { message: string } }>(`${path}/commits`),
      this.#api.all<{ user: RawUser; submitted_at?: string; body: string; state: string; commit_id: string | null; author_association: string }>(`${path}/reviews`),
      this.#api.all<RawLineComment>(`${path}/comments`),
      this.#api.all<RawComment>(`${this.#repo}/issues/${number}/comments`),
      this.#api.get<{ check_runs: RawCheckRun[] }>(`${this.#repo}/commits/${pull.head.sha}/check-runs?per_page=100`),
      this.#api.all<RawRule>(`${this.#repo}/rules/branches/${encodeURIComponent(pull.base.ref)}`),
    ]);
    return {
      ...summary(pull),
      body: pull.body ?? '',
      head: pull.head.sha,
      rebaseable: pull.mergeable === null ? null : pull.mergeable && pull.rebaseable !== false,
      approvals: Math.max(0, ...rules.map((rule) => (rule.type === 'pull_request' ? rule.parameters.required_approving_review_count : 0))),
      checks: checks(runs.check_runs, rules),
      reviews: reviews.filter((review) => review.submitted_at && REVIEW_STATES[review.state]).map((review) => ({
        author: nameOf(review.user), at: review.submitted_at!, body: review.body, state: REVIEW_STATES[review.state]!, commit: review.commit_id ?? '',
        counts: review.user !== null && review.user.type !== 'Bot' && WRITERS.includes(review.author_association),
      })),
      comments: comments.map(comment),
      threads: threads(lineComments),
      files: files.map((file) => ({ path: file.filename, previousPath: file.previous_filename ?? null, kind: FILE_KINDS[file.status] ?? 'geändert', added: file.additions, deleted: file.deletions, patch: file.patch ?? null })),
      commits: commits.map((entry) => ({ hash: entry.sha, subject: entry.commit.message.split('\n')[0]! })),
    };
  }

  async review(number: number, { event, body, head, comments }: ReviewInput): Promise<void> {
    await this.#api.send('POST', `${this.#repo}/pulls/${number}/reviews`, {
      commit_id: head, event: EVENTS[event], body,
      comments: comments.map(({ lines: { path, from, to }, body: text }) => ({
        path, body: text, line: to.line, side: to.side,
        ...(from.line === to.line && from.side === to.side ? {} : { start_line: from.line, start_side: from.side }),
      })),
    });
  }

  async reply(number: number, comment: number, body: string): Promise<void> {
    await this.#api.send('POST', `${this.#repo}/pulls/${number}/comments/${comment}/replies`, { body });
  }

  /**
   * Über den asynchronen Weg, weil nur er die Umgehung ausdrücklich verlangt (`bypass_rules`).
   * Der ältere Endpunkt ließe einen Admin auch ohne Freigabe durch, ohne es zu sagen.
   */
  async merge(number: number, head: string, bypass: boolean): Promise<void> {
    const path = `${this.#repo}/pulls/${number}/merge-async`;
    let result = await this.#api.send<MergeResult>('PUT', path, { sha: head, merge_method: 'rebase', merge_action: 'direct_merge', bypass_rules: bypass });
    const { uuid } = result.details;
    for (let attempt = 0; result.status === 'pending' && attempt < 60; attempt++) {
      await wait(this.#pause);
      result = await this.#api.get<MergeResult>(`${path}/${uuid}`);
    }
    if (result.status === 'pending') throw new Error('GitHub arbeitet noch am Merge. Lade die Seite gleich neu.');
    if (result.status !== 'merged') throw new Error(`GitHub hat den Merge abgelehnt: ${result.details.message}`);
  }
}
