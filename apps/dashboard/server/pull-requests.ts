import { findLines, formatRows, linesLabel, parsePatch } from '@factory/workflow';
import type { ContextContent, DiffLines } from '@factory/workflow';
import type { Check } from './backlog.ts';
import { RuleError } from './factory.ts';

export interface PullSummary {
  number: number;
  title: string;
  url: string;
  author: string;
  /** Von einer App eingereicht, zum Beispiel vom Agenten der Factory. */
  bot: boolean;
  state: 'offen' | 'gemergt' | 'geschlossen';
  draft: boolean;
  branch: string;
  base: string;
  updatedAt: string;
}

export interface PullFile {
  path: string;
  /** Früherer Name bei Umbenennungen. */
  previousPath: string | null;
  kind: 'neu' | 'gelöscht' | 'umbenannt' | 'geändert';
  added: number;
  deleted: number;
  /** null bei Binärdateien und wenn die Änderung für GitHub zu groß ist. */
  patch: string | null;
}

export interface PullReview {
  author: string;
  at: string;
  body: string;
  state: 'freigabe' | 'änderungen' | 'kommentar' | 'verworfen';
  commit: string;
  /** Nur ein Mensch mit Schreibrecht entscheidet mit. In einem öffentlichen Repository kann jeder ein Review abgeben. */
  counts: boolean;
}

export interface PullComment {
  id: number;
  author: string;
  at: string;
  body: string;
}

/** Kommentare zu einer Stelle im Diff. Ohne `lines` gibt es die Stelle im aktuellen Stand nicht mehr. */
export interface PullThread extends PullComment {
  path: string;
  lines: DiffLines | null;
  replies: PullComment[];
}

export interface PullCheck extends Omit<Check, 'state'> {
  state: Check['state'] | 'ausstehend';
  required: boolean;
}

export type MergeBlocker =
  | { kind: 'geschlossen' | 'entwurf' | 'basis' | 'konflikt' | 'unbekannt' | 'freigabe' }
  | { kind: 'checks'; names: string[] }
  | { kind: 'änderungen'; by: string[] };

export interface PullData extends PullSummary {
  body: string;
  /** Letzter Commit des Pull Requests. Review und Merge gelten immer für genau diesen Stand. */
  head: string;
  /** Lässt sich der Branch per Rebase einfügen? null, solange GitHub es noch berechnet. */
  rebaseable: boolean | null;
  /** So viele Freigaben verlangt GitHub. */
  approvals: number;
  checks: PullCheck[];
  reviews: PullReview[];
  comments: PullComment[];
  threads: PullThread[];
  files: PullFile[];
  commits: { hash: string; subject: string }[];
}

export interface PullDetail extends PullData {
  /** Eigene Pull Requests lässt GitHub niemanden freigeben. */
  own: boolean;
  approvedBy: string[];
  /** `ausnahme`: eigener Pull Request ohne Freigabe (CON-002). null: Merge ist nicht möglich. */
  merge: { way: 'freigegeben' | 'ausnahme' | null; blockers: MergeBlocker[] };
}

export interface ReviewInput {
  event: 'freigeben' | 'änderungen' | 'kommentar';
  body: string;
  head: string;
  comments: { lines: DiffLines; body: string }[];
}

/** Zugriff auf Pull Requests mit der Anmeldung der Person. Agenten bekommen ihn nie. */
export interface PullRequestStore {
  list(): Promise<PullSummary[]>;
  get(number: number): Promise<PullData>;
  review(number: number, review: ReviewInput): Promise<void>;
  reply(number: number, comment: number, body: string): Promise<void>;
  /** Fügt genau den Stand `head` per Rebase ein. Nur mit `bypass` dürfen Regeln umgangen werden. */
  merge(number: number, head: string, bypass: boolean): Promise<void>;
}

const BASE = 'main';

/** Regeln aus CON-002. Ohne Zugriff auf GitHub, damit sie sich einzeln prüfen lassen. */
export function decide(pull: PullData, login: string): Pick<PullDetail, 'own' | 'approvedBy' | 'merge'> {
  const own = pull.author === login;
  const latest = new Map<string, PullReview>();
  // Ein Kommentar hebt eine frühere Entscheidung nicht auf.
  for (const review of pull.reviews) if (review.counts && review.author !== pull.author && review.state !== 'kommentar') latest.set(review.author, review);
  const decisions = [...latest.values()];
  const approvedBy = decisions.filter((entry) => entry.state === 'freigabe' && entry.commit === pull.head).map((entry) => entry.author);
  const refusedBy = decisions.filter((entry) => entry.state === 'änderungen').map((entry) => entry.author);
  const missing = pull.checks.filter((check) => check.required && check.state !== 'bestanden' && check.state !== 'neutral').map((check) => check.name);
  const approved = approvedBy.length >= Math.max(1, pull.approvals);

  const blockers: MergeBlocker[] = [];
  if (pull.state !== 'offen') blockers.push({ kind: 'geschlossen' });
  else {
    if (pull.draft) blockers.push({ kind: 'entwurf' });
    if (pull.base !== BASE) blockers.push({ kind: 'basis' });
    if (pull.rebaseable !== true) blockers.push({ kind: pull.rebaseable === null ? 'unbekannt' : 'konflikt' });
    if (missing.length) blockers.push({ kind: 'checks', names: missing });
    if (refusedBy.length) blockers.push({ kind: 'änderungen', by: refusedBy });
    if (!approved && !own) blockers.push({ kind: 'freigabe' });
  }
  return { own, approvedBy, merge: { way: blockers.length ? null : approved ? 'freigegeben' : 'ausnahme', blockers } };
}

/** So viel Diff geht höchstens an die KI. */
const MAX_DIFF = 150_000;
const STATES: Record<PullReview['state'], string> = { freigabe: 'Freigabe', änderungen: 'Änderungen verlangt', kommentar: 'Kommentar', verworfen: 'verworfen' };

/** Was die KI im Chat über einen Pull Request erfährt. `note` ordnet den Stand ein, wenn es nicht der neueste oder nicht der angezeigte ist. */
export function describePull(pull: PullDetail, lines: DiffLines | null, note: string | null = null): ContextContent {
  const place = (thread: PullThread) => `${thread.path}${thread.lines ? `, Zeilen ${linesLabel(thread.lines)}` : ' (Stelle inzwischen geändert)'}`;
  let marked: { label: string; text: string } | null = null;
  const file = lines && pull.files.find((entry) => entry.path === lines.path);
  if (lines && file?.patch) {
    const rows = parsePatch(file.patch);
    const found = findLines(rows, lines);
    if (found) marked = { label: `${lines.path}, Zeilen ${linesLabel(lines)}`, text: formatRows(rows.slice(found.first, found.last + 1)) };
  }
  // Die Datei mit der Markierung zuerst, damit sie sicher hineinpasst.
  const files = file ? [file, ...pull.files.filter((entry) => entry !== file)] : pull.files;
  const shown: string[] = [];
  const omitted: string[] = [];
  let size = 0;
  for (const entry of files) {
    if (entry.patch === null || size + entry.patch.length > MAX_DIFF) omitted.push(entry.path);
    else {
      size += entry.patch.length;
      shown.push(`--- ${entry.previousPath ?? entry.path}\n+++ ${entry.path} (${entry.kind})\n${entry.patch}`);
    }
  }
  return {
    kind: 'pull-request', number: pull.number, marked,
    description: [
      `#${pull.number} ${pull.title} (${pull.state}), ${pull.author}, Branch ${pull.branch} nach ${pull.base}, Stand ${pull.head.slice(0, 8)}`,
      ...(note ? [note] : []),
      `Commits:\n${pull.commits.map((commit) => `- ${commit.hash.slice(0, 8)} ${commit.subject}`).join('\n')}`,
      `Checks: ${pull.checks.map((check) => `${check.name} ${check.state}${check.required ? ' (Pflicht)' : ''}`).join(', ') || 'keine'}`,
      `Beschreibung:\n${pull.body || 'keine'}`,
      ...pull.reviews.map((review) => `Review von ${review.author}, ${STATES[review.state]}:\n${review.body}`),
      ...pull.comments.map((comment) => `Kommentar von ${comment.author}:\n${comment.body}`),
      ...pull.threads.map((thread) => `Kommentar zu ${place(thread)}:\n${[thread, ...thread.replies].map((entry) => `${entry.author}: ${entry.body}`).join('\n')}`),
    ].join('\n\n'),
    diff: [...shown, ...(omitted.length ? [`Ohne Diff, weil zu groß oder keine Textdatei: ${omitted.join(', ')}`] : [])].join('\n\n'),
  };
}

/** So viele gelesene Stände bleiben im Speicher. */
const MAX_SEEN = 20;

/** Review und Merge durch die Person. Prüft die Regeln gegen den frischen Stand, nicht gegen den, den der Browser zeigt. */
export class PullRequests {
  readonly #store: PullRequestStore;
  readonly #login: () => Promise<string>;
  /** Zuletzt ausgelieferte Stände je Commit, der älteste zuerst. GitHub liefert Checks und Diff nur zum neuesten. */
  readonly #seen = new Map<string, PullDetail>();

  constructor(store: PullRequestStore, login: () => Promise<string>) {
    this.#store = store;
    this.#login = login;
  }

  list(): Promise<PullSummary[]> {
    return this.#store.list();
  }

  async get(number: number): Promise<PullDetail> {
    const [pull, login] = await Promise.all([this.#store.get(number), this.#login()]);
    const detail = { ...pull, ...decide(pull, login) };
    this.#keep(detail);
    return detail;
  }

  #keep(pull: PullDetail): void {
    const key = `${pull.number}@${pull.head}`;
    this.#seen.delete(key);
    this.#seen.set(key, pull);
    if (this.#seen.size > MAX_SEEN) this.#seen.delete(this.#seen.keys().next().value!);
  }

  /** Für den Chat derselbe Stand, den die Seite zeigt, auch wenn inzwischen Commits dazukamen. */
  async context(number: number, head: string | undefined, lines: DiffLines | null): Promise<ContextContent> {
    const current = await this.get(number);
    if (!head || head === current.head) return describePull(current, lines);
    const newest = current.head.slice(0, 8);
    const shown = this.#seen.get(`${number}@${head}`);
    if (shown) {
      this.#keep(shown);
      return describePull(shown, lines, `Die Person sieht genau diesen Stand. Inzwischen gibt es den neueren Stand ${newest}, den sie noch nicht geöffnet hat.`);
    }
    // Nach einem Neustart fehlt der alte Stand. Die markierten Zeilen könnten im neuen woanders stehen.
    return describePull(current, null, `Die Person sieht noch den älteren Stand ${head.slice(0, 8)}, der hier nicht mehr vorliegt. Alle Angaben gelten für den neueren Stand ${newest}.${lines ? ` Markiert hatte sie im älteren Stand ${lines.path}, Zeilen ${linesLabel(lines)}.` : ''}`);
  }

  async #current(number: number, head: string): Promise<PullDetail> {
    const pull = await this.get(number);
    if (pull.state !== 'offen') throw new RuleError(`Der Pull Request ist ${pull.state}.`);
    if (pull.head !== head) throw new RuleError('Der Pull Request hat neue Commits. Sieh sie dir zuerst an.');
    return pull;
  }

  async review(number: number, review: ReviewInput): Promise<void> {
    const pull = await this.#current(number, review.head);
    if (pull.own && review.event !== 'kommentar') throw new RuleError('Deinen eigenen Pull Request kannst du nur kommentieren.');
    if (review.event === 'änderungen' && !review.body) throw new RuleError('Beschreibe, was sich ändern soll.');
    if (review.event === 'kommentar' && !review.body && !review.comments.length) throw new RuleError('Der Kommentar fehlt.');
    for (const { lines } of review.comments) {
      const patch = pull.files.find((file) => file.path === lines.path)?.patch;
      const rows = patch ? parsePatch(patch) : [];
      const found = findLines(rows, lines);
      if (!found || rows[found.first]!.hunk !== rows[found.last]!.hunk) throw new RuleError(`Die Zeilen ${linesLabel(lines)} in ${lines.path} lassen sich nicht kommentieren.`);
    }
    await this.#store.review(number, review);
  }

  async reply(number: number, comment: number, body: string): Promise<void> {
    await this.#store.reply(number, comment, body);
  }

  /** `exception` ist die ausdrückliche Bestätigung, einen eigenen Pull Request ohne Freigabe zu mergen. */
  async merge(number: number, head: string, exception: boolean): Promise<void> {
    const { merge } = await this.#current(number, head);
    if (merge.way === null) throw new RuleError('Der Pull Request lässt sich noch nicht mergen. Lade die Seite neu, dort stehen die Gründe.');
    if (merge.way === 'ausnahme' && !exception) throw new RuleError('Ohne Freigabe geht das nur als bestätigte Ausnahme.');
    await this.#store.merge(number, head, merge.way === 'ausnahme');
  }
}
