import { execFileSync } from 'node:child_process';
import { parseCommit, taskProblems, ticketProblems } from '../packages/workflow/src/commit-message.ts';

/** Prüft alle Commits, die ein PR auf main bringt (CON-004). Aufruf: check-commits.ts <Basis> <Stand> */
const [base, head] = process.argv.slice(2);
const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env;
if (!base || !head || !repository) throw new Error('Aufruf: GITHUB_REPOSITORY=besitzer/name node scripts/check-commits.ts <Basis> <Stand>');

const log = execFileSync('git', ['log', '--reverse', '-z', '--format=%H%n%P%n%B', `${base}..${head}`], { encoding: 'utf8' });
interface Issue {
  title: string;
  type?: { name: string } | null;
  pull_request?: unknown;
  parent_issue_url?: string | null;
}

/** Liefert das Issue oder den Grund, warum es nicht zählt. */
async function issue(number: number): Promise<Issue | string> {
  const response = await fetch(`https://api.github.com/repos/${repository}/issues/${number}`, {
    headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  if (!response.ok) return response.status === 404 ? `Das Issue #${number} gibt es nicht.` : `Das Issue #${number} ließ sich nicht lesen (${response.status}).`;
  const found = (await response.json()) as Issue;
  return found.pull_request ? `#${number} ist ein Pull Request und kein Issue.` : found;
}

const seen = new Set<number>();
let failed = false;

for (const entry of log.split('\0').filter((text) => text.trim())) {
  const [hash = '', parents = '', ...message] = entry.split('\n');
  const { commit, tasks, problems } = parseCommit(message.join('\n'));
  if (parents.includes(' ')) problems.push('Merge-Commits sind auf main nicht erlaubt. Bitte rebasen.');
  if (commit) {
    if (seen.has(commit.ticket)) problems.push(`#${commit.ticket} hat schon einen Commit in diesem PR. Erlaubt ist einer je Ticket.`);
    seen.add(commit.ticket);
    const ticket = await issue(commit.ticket);
    problems.push(...(typeof ticket === 'string' ? [ticket] : ticketProblems(commit, { title: ticket.title, type: ticket.type?.name ?? null })));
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
if (failed) process.exitCode = 1;
