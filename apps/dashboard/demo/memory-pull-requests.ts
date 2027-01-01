import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git } from '../server/git.ts';
import { readChanges } from '../server/history.ts';
import type { PullComment, PullData, PullRequestStore, PullReview, PullSummary, PullThread, ReviewInput } from '../server/pull-requests.ts';
import { DEMO_AGENT, type MemoryBacklog } from './memory-backlog.ts';

const AGENT_BODY = `<!-- Kommentare der Vorlage sieht man nicht. -->
## Beschreibung

Lange Titel brechen jetzt um, statt aus der Karte zu laufen. Closes #5.

## Änderung manuell nachvollziehen

\`\`\`gherkin
Scenario: Langer Titel bleibt in der Karte
  Given ein Ticket mit einem Titel von 200 Zeichen
  When ich das Board öffne
  Then endet der Titel mit „…“ innerhalb der Karte
\`\`\`

## Most critical change

\`src/title.js\` kürzt jeden Titel in der Oberfläche.

<details><summary>Annahmen des Agenten</summary>

- 80 Zeichen reichen, um ein Ticket zu erkennen.

</details>`;

/** Pull Requests im Speicher. Commits und Änderungen kommen aus dem echten Git-Repository der Demo. */
export class MemoryPullRequests implements PullRequestStore {
  readonly #backlog: MemoryBacklog;
  /** Ordner von origin, der dessen .git enthält. */
  readonly #origin: string;
  readonly #extra = new Map<number, { reviews: PullReview[]; comments: PullComment[]; threads: PullThread[] }>();
  /** Merges in der Reihenfolge, in der sie GitHub erreicht hätten. */
  readonly merged: { number: number; head: string; bypass: boolean }[] = [];
  #id = 1;

  constructor(backlog: MemoryBacklog, origin: string) {
    this.#backlog = backlog;
    this.#origin = dirname(origin);
  }

  #find(number: number) {
    const pull = this.#backlog.pulls.find((entry) => entry.number === number);
    if (!pull) throw new Error(`Pull Request #${number} gibt es nicht.`);
    return pull;
  }

  #notes(number: number) {
    if (!this.#extra.has(number)) this.#extra.set(number, { reviews: [], comments: [], threads: [] });
    return this.#extra.get(number)!;
  }

  #summary({ number, title, url, author, state, branch }: MemoryBacklog['pulls'][number]): PullSummary {
    return { number, title, url, author, bot: author === DEMO_AGENT, state, draft: false, branch, base: 'main', updatedAt: new Date().toISOString() };
  }

  async list(): Promise<PullSummary[]> {
    return this.#backlog.pulls.map((pull) => this.#summary(pull)).reverse();
  }

  async get(number: number): Promise<PullData> {
    const pull = this.#find(number);
    const [head, log, changes] = await Promise.all([
      git(this.#origin, ['rev-parse', pull.branch]),
      git(this.#origin, ['log', '--reverse', '--format=%H %s', `main..${pull.branch}`]),
      readChanges(this.#origin, ['diff', `main...${pull.branch}`]),
    ]);
    return {
      ...this.#summary(pull), ...this.#notes(number), body: pull.body, head, rebaseable: true, approvals: 1,
      checks: pull.checks.map((check) => ({ ...check, required: true })),
      files: changes.map((file) => ({ path: file.path, previousPath: null, kind: file.patch?.startsWith('@@ -0,0') ? 'neu' : 'geändert', added: file.added ?? 0, deleted: file.deleted ?? 0, patch: file.patch })),
      commits: log.split('\n').filter(Boolean).map((line) => ({ hash: line.slice(0, 40), subject: line.slice(41) })),
    };
  }

  #comment(body: string, author = this.#backlog.person): PullComment {
    return { id: this.#id++, author, at: new Date().toISOString(), body };
  }

  async review(number: number, { event, body, head, comments }: ReviewInput): Promise<void> {
    const notes = this.#notes(number);
    const state = event === 'freigeben' ? 'freigabe' : event;
    notes.reviews.push({ author: this.#backlog.person, at: new Date().toISOString(), body, state, commit: head, counts: true });
    for (const { lines, body: text } of comments) notes.threads.push({ ...this.#comment(text), path: lines.path, lines, replies: [] });
  }

  async reply(number: number, comment: number, body: string): Promise<void> {
    this.#notes(number).threads.find((thread) => thread.id === comment)!.replies.push(this.#comment(body));
  }

  async merge(number: number, head: string, bypass: boolean): Promise<void> {
    this.#backlog.merge(this.#find(number).number);
    this.merged.push({ number, head, bypass });
  }

  /** Ein neuer Commit auf einem Branch von origin. */
  async commit(branch: string, message: string, files: Record<string, string>): Promise<void> {
    const folder = await mkdtemp(join(dirname(this.#origin), 'pr-'));
    // Worktree statt Klon: Für Klon und Push startet Git eine Shell, und die fehlt in der Sandbox unter Windows.
    const exists = await git(this.#origin, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false);
    await git(this.#origin, ['worktree', 'add', '--quiet', '-B', branch, folder, exists ? branch : 'main']);
    for (const [file, text] of Object.entries(files)) {
      await mkdir(dirname(join(folder, file)), { recursive: true });
      await writeFile(join(folder, file), text);
    }
    await git(folder, ['add', '--all']);
    await git(folder, ['-c', 'user.name=Factory Demo', '-c', 'user.email=demo@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', message]);
    await git(this.#origin, ['worktree', 'remove', '--force', folder]);
  }

  /** Je ein Pull Request des Agenten und der Person, damit beide Wege zum Merge zu sehen sind. */
  async seed(): Promise<{ agent: number; own: number }> {
    const fix = 'fix(#5): Lange Titel laufen aus der Karte';
    await this.commit('fix/5-lange-titel', fix, {
      'src/title.js': 'const LIMIT = 80;\n\n/** Kürzt lange Titel für die Karte. */\nexport function shorten(title) {\n  return title.length > LIMIT ? `${title.slice(0, LIMIT - 1)}…` : title;\n}\n',
      'test/title.test.js': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { shorten } from '../src/title.js';\n\ntest('kürzt lange Titel', () => assert.equal(shorten('x'.repeat(200)).length, 80));\n",
    });
    const agent = await this.#backlog.createPull({ branch: 'fix/5-lange-titel', title: fix, body: AGENT_BODY });
    this.#notes(agent.number).comments.push(this.#comment('Die Grenze von 80 Zeichen steht fest im Code. Passt das für schmale Fenster?', 'kollegin'));
    const chore = 'chore(#6): Abhängigkeiten aktualisieren';
    await this.commit('chore/6-abhaengigkeiten', chore, { 'package.json': '{ "name": "demo", "type": "module", "private": true, "engines": { "node": ">=22" } }\n' });
    const own = await this.#backlog.createPull({ branch: 'chore/6-abhaengigkeiten', title: chore, body: 'Setzt Node 22 voraus.', author: this.#backlog.person });
    return { agent: agent.number, own: own.number };
  }
}
