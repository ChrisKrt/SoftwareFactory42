import { git } from './git.ts';

export interface Commit {
  hash: string;
  parents: string[];
  author: string;
  date: string;
  subject: string;
}

export interface History {
  branch: string;
  total: number;
  commits: Commit[];
  /** Letzter Commit von main auf GitHub, null wenn origin nicht erreichbar ist. */
  remote: string | null;
  /** Abstand zu GitHub. `behind` ist null, wenn die neuen Commits hier noch nicht geholt wurden. */
  ahead: number;
  behind: number | null;
}

export interface CommitFile {
  path: string;
  /** null bei Binärdateien. */
  added: number | null;
  deleted: number | null;
  /** null, wenn die Änderung zu groß für die Anzeige ist. */
  patch: string | null;
}

export interface CommitDetail extends Commit {
  body: string;
  trailers: string[];
  files: CommitFile[];
}

const BRANCH = 'main';
const MAX_PATCH = 40_000;
/** Grenze für alle Änderungen eines Commits zusammen. */
const MAX_PATCHES = 600_000;
/** Zeilen wie `Co-authored-by: …`. Sie bilden immer den letzten Absatz. */
const TRAILER = /^[A-Z][a-z]+(-[A-Za-z]+)+: /;
const FORMAT = '%H%x1f%P%x1f%an%x1f%aI%x1f%s';

/** In der CI fehlt ein lokales main, dort zählt der ausgecheckte Stand. */
async function tip(root: string): Promise<{ branch: string; ref: string }> {
  for (const ref of [`refs/heads/${BRANCH}`, `refs/remotes/origin/${BRANCH}`]) {
    if (await git(root, ['rev-parse', '--verify', '--quiet', ref]).then(() => true, () => false)) return { branch: ref.replace(/^refs\/(heads|remotes)\//, ''), ref };
  }
  return { branch: 'HEAD', ref: 'HEAD' };
}

function parse(line: string): Commit {
  const [hash, parents, author, date, subject] = line.split('\x1f') as [string, string, string, string, string];
  return { hash, parents: parents.split(' ').filter(Boolean), author, date, subject };
}

export async function readHistory(root: string, limit: number): Promise<History> {
  const { branch, ref } = await tip(root);
  const [log, total, remote] = await Promise.all([
    git(root, ['log', '--topo-order', `--max-count=${limit}`, `--format=${FORMAT}`, ref]),
    git(root, ['rev-list', '--count', ref]),
    // ls-remote ändert lokal nichts: Pull bleibt Sache der Person.
    git(root, ['ls-remote', 'origin', `refs/heads/${BRANCH}`]).then((text) => text.split(/\s/)[0] || null, () => null),
  ]);
  const distance = remote === null ? '0\t0' : await git(root, ['rev-list', '--left-right', '--count', `${ref}...${remote}`]).catch(() => null);
  const [ahead, behind] = distance?.split('\t').map(Number) ?? [0, null];
  return { branch, total: Number(total), commits: log.split('\n').filter(Boolean).map(parse), remote, ahead: ahead!, behind: behind! };
}

/** Änderungen je Datei. `args` ist ein `git`-Befehl, der einen Diff ausgibt, samt Commits. */
export async function readChanges(root: string, [command, ...args]: [string, ...string[]]): Promise<CommitFile[]> {
  const options = ['--no-renames', '--no-ext-diff', '--no-textconv', '--no-color'];
  const [numbers, patch] = await Promise.all([
    git(root, [command, ...options, '--numstat', '-z', ...args]),
    git(root, [command, ...options, '--patch', ...args]),
  ]);
  const patches = patch.split(/^(?=diff --git )/m).filter((part) => part.startsWith('diff --git '));
  let shown = 0;
  return numbers.split('\0').filter((entry) => entry.trim()).map((entry, index) => {
    const [added, deleted, path] = entry.trimStart().split('\t') as [string, string, string];
    const change = patches[index]?.replace(/^[\s\S]*?(?=^@@ |$(?![\s\S]))/m, '').trimEnd() ?? '';
    return { path, added: added === '-' ? null : Number(added), deleted: deleted === '-' ? null : Number(deleted), patch: change.length > MAX_PATCH || (shown += change.length) > MAX_PATCHES ? null : change };
  });
}

/** `hash` muss ein vollständiger Commit-Hash sein, das prüft der Aufrufer. */
export async function readCommit(root: string, hash: string): Promise<CommitDetail | null> {
  if (!await git(root, ['cat-file', '-e', `${hash}^{commit}`]).then(() => true, () => false)) return null;
  const [head, body, files] = await Promise.all([
    git(root, ['show', '--no-patch', `--format=${FORMAT}`, hash]),
    git(root, ['show', '--no-patch', '--format=%b', hash]),
    // Merges zeigen, was sie gegenüber dem ersten Parent ändern.
    readChanges(root, ['show', '--first-parent', '-m', '--format=', hash]),
  ]);
  const paragraphs = body.replaceAll('\r\n', '\n').trim().split(/\n{2,}/);
  const last = paragraphs.at(-1)!.split('\n');
  const trailers = last.every((line) => TRAILER.test(line)) ? last : [];
  if (trailers.length) paragraphs.pop();
  return {
    ...parse(head),
    body: paragraphs.join('\n\n'),
    // Adressen gehören nicht in die Oberfläche.
    trailers: trailers.map((line) => line.replace(/\s*<[^<>]*@[^<>]*>/, '')),
    files,
  };
}
