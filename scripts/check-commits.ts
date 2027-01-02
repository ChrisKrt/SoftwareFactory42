import { execFileSync } from 'node:child_process';
import { closedBy, parseCommit, taskProblems, ticketProblems } from '../packages/workflow/src/commit-message.ts';
import { UPDATE_BOT, botUpdateProblems, claimsBotUpdate } from '../packages/workflow/src/update-bot.ts';
import type { PullCommit } from '../packages/workflow/src/update-bot.ts';

/** Prüft alle Commits, die ein PR auf main bringt (CON-004), und mit der Nummer des PR auch, ob er ihre Tickets verlinkt. Aufruf: check-commits.ts <Basis> <Stand> [PR] */
const [base, head, pull] = process.argv.slice(2);
const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env;
if (!base || !head || !repository) throw new Error('Aufruf: GITHUB_REPOSITORY=besitzer/name node scripts/check-commits.ts <Basis> <Stand> [PR]');

const git = (...args: string[]) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8' });
const log = git('log', '--reverse', '-z', '--format=%H%n%P%n%B', `${base}..${head}`);
interface Issue {
  title: string;
  type?: { name: string } | null;
  pull_request?: unknown;
  parent_issue_url?: string | null;
}

// GitHub Actions setzt GITHUB_API_URL, die Tests richten sie auf einen Ersatz.
const read = (path: string) => fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${repository}/${path}`, {
  headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
});

/** Liefert das Issue oder den Grund, warum es nicht zählt. */
async function issue(number: number): Promise<Issue | string> {
  const response = await read(`issues/${number}`);
  if (!response.ok) return response.status === 404 ? `Das Issue #${number} gibt es nicht.` : `Das Issue #${number} ließ sich nicht lesen (${response.status}).`;
  const found = (await response.json()) as Issue;
  return found.pull_request ? `#${number} ist ein Pull Request und kein Issue.` : found;
}

/** Der PR, frisch gelesen statt aus dem Ereignis: So genügt nach einer Korrektur der Beschreibung ein neuer Start des Checks. */
async function pullRequest(): Promise<{ body: string | null; user: { login: string } }> {
  const response = await read(`pulls/${pull}`);
  if (!response.ok) throw new Error(`Der Pull Request #${pull} ließ sich nicht lesen (${response.status}).`);
  return (await response.json()) as { body: string | null; user: { login: string } };
}
const request = pull ? await pullRequest() : null;

async function pullCommit(hash: string, pullAuthor: string): Promise<PullCommit> {
  const response = await read(`commits/${hash}`);
  if (!response.ok) throw new Error(`Der Commit ${hash.slice(0, 8)} ließ sich nicht lesen (${response.status}).`);
  const found = (await response.json()) as { author: { login: string } | null; commit: { verification?: { verified: boolean } } };
  const changes = git('show', '--format=', '--no-renames', '--no-ext-diff', '--no-textconv', '-U0', hash, '--', '.github/workflows');
  // Nur Zeilen innerhalb eines Blocks: Davor stehen die Kopfzeilen mit --- und +++.
  const workflowLines = changes.split(/^diff --git .*$/m).flatMap((file) => file.split(/^@@.*$/m).slice(1))
    .flatMap((block) => block.split('\n').filter((line) => /^[+-]/.test(line)).map((line) => line.slice(1)));
  return {
    pullAuthor,
    author: found.author?.login ?? null,
    verified: found.commit.verification?.verified === true,
    files: git('diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', hash).split('\0').filter(Boolean),
    workflowLines,
  };
}

const seen = new Set<number>();
const named = new Set<number>();
let failed = false;

for (const entry of log.split('\0').filter((text) => text.trim())) {
  const [hash = '', parents = '', ...message] = entry.split('\n');
  const update = request?.user.login === UPDATE_BOT && !parents.includes(' ') ? await pullCommit(hash, request.user.login) : null;
  if (update && claimsBotUpdate(update)) {
    const problems = botUpdateProblems(update);
    failed ||= problems.length > 0;
    console.log(`${problems.length ? '✗' : '✓'} ${hash.slice(0, 8)} ${message[0]}${problems.map((problem) => `\n    ${problem}`).join('')}`);
    continue;
  }
  const { commit, tasks, problems } = parseCommit(message.join('\n'));
  if (parents.includes(' ')) problems.push('Merge-Commits sind auf main nicht erlaubt. Bitte rebasen.');
  if (commit) {
    if (seen.has(commit.ticket)) problems.push(`#${commit.ticket} hat schon einen Commit in diesem PR. Erlaubt ist einer je Ticket.`);
    seen.add(commit.ticket);
    const ticket = await issue(commit.ticket);
    problems.push(...(typeof ticket === 'string' ? [ticket] : ticketProblems(commit, { title: ticket.title, type: ticket.type?.name ?? null })));
    for (const number of [commit.ticket, ...tasks.map((task) => task.number)]) named.add(number);
    for (const task of tasks) {
      const found = await issue(task.number);
      problems.push(...(typeof found === 'string' ? [found] : taskProblems(task, commit.ticket, {
        title: found.title, type: found.type?.name ?? null, parent: Number(/\/issues\/(\d+)$/.exec(found.parent_issue_url ?? '')?.[1]) || null,
      })));
    }
  }
  failed ||= problems.length > 0;
  console.log(`${problems.length ? '✗' : '✓'} ${hash.slice(0, 8)} ${message[0]}${problems.map((problem) => `\n    ${problem}`).join('')}`);
}
if (request) {
  const closed = closedBy(request.body ?? '');
  const missing = [...named].filter((number) => !closed.has(number));
  failed ||= missing.length > 0;
  console.log(missing.length
    ? `✗ Die Beschreibung verlinkt nicht alle Tickets. Ergänze ${missing.map((number) => `„Closes #${number}“`).join(', ')} und starte den Check neu.`
    : '✓ Die Beschreibung verlinkt alle Tickets.');
}
if (failed) process.exitCode = 1;
