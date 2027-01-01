import { rm } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDemo } from '../demo/create-demo.ts';
import { loadConfig } from '../server/config.ts';
import { GitHubPullRequests } from '../server/github-pull-requests.ts';
import { decide, describePull } from '../server/pull-requests.ts';
import type { PullData, PullReview } from '../server/pull-requests.ts';
import { join } from 'node:path';

const HEAD = 'a'.repeat(40);
const pull = (change: Partial<PullData> = {}): PullData => ({
  number: 9, title: 'T', url: 'u', author: 'agent[bot]', bot: true, state: 'offen', draft: false, branch: 'b', base: 'main', updatedAt: '', body: '', head: HEAD, rebaseable: true, approvals: 1,
  checks: [{ name: 'test', state: 'bestanden', url: null, required: true }, { name: 'extra', state: 'fehlgeschlagen', url: null, required: false }],
  reviews: [], comments: [], threads: [], files: [], commits: [], ...change,
});
const review = (change: Partial<PullReview> = {}): PullReview => ({ author: 'person', at: '', body: '', state: 'freigabe', commit: HEAD, counts: true, ...change });

describe('Regeln für den Merge (CON-002)', () => {
  const merge = (change: Partial<PullData>, login = 'person') => {
    const { way, blockers } = decide(pull(change), login).merge;
    return way ?? blockers.map((entry) => entry.kind);
  };

  test('verlangt für fremde Pull Requests eine Freigabe des aktuellen Stands durch einen Menschen mit Schreibrecht', () => {
    expect(merge({})).toEqual(['freigabe']);
    expect(merge({ reviews: [review()] })).toBe('freigegeben');
    expect(merge({ reviews: [review({ commit: 'b'.repeat(40) })] })).toEqual(['freigabe']);
    expect(merge({ reviews: [review({ counts: false })] })).toEqual(['freigabe']);
    expect(merge({ reviews: [review({ author: 'agent[bot]' })] })).toEqual(['freigabe']);
    expect(merge({ approvals: 2, reviews: [review()] })).toEqual(['freigabe']);
    expect(merge({ approvals: 0 })).toEqual(['freigabe']);
  });

  test('lässt die letzte Entscheidung zählen, ein Kommentar ändert sie nicht', () => {
    expect(merge({ reviews: [review({ state: 'änderungen' }), review({ state: 'kommentar' })] })).toEqual(['änderungen', 'freigabe']);
    expect(merge({ reviews: [review({ state: 'änderungen' }), review()] })).toBe('freigegeben');
    expect(merge({ reviews: [review(), review({ state: 'verworfen' })] })).toEqual(['freigabe']);
  });

  test('bietet die Ausnahme nur der Person für ihren eigenen Pull Request an, aber nie an Checks vorbei', () => {
    expect(merge({ author: 'person' })).toBe('ausnahme');
    expect(merge({ author: 'person' }, 'andere')).toEqual(['freigabe']);
    expect(merge({ author: 'person', reviews: [review({ author: 'andere' })] })).toBe('freigegeben');
    for (const state of ['läuft', 'fehlgeschlagen', 'ausstehend'] as const) expect(merge({ author: 'person', checks: [{ name: 'test', state, url: null, required: true }] })).toEqual(['checks']);
  });

  test('sperrt Entwürfe, andere Ziele, Konflikte und Geschlossenes', () => {
    const reviews = [review()];
    expect(merge({ reviews, draft: true, base: 'andere', rebaseable: false })).toEqual(['entwurf', 'basis', 'konflikt']);
    expect(merge({ reviews, rebaseable: null })).toEqual(['unbekannt']);
    expect(merge({ reviews, state: 'gemergt' })).toEqual(['geschlossen']);
  });
});

describe('Review und Merge durch die Person', () => {
  let demo: Awaited<ReturnType<typeof createDemo>>;
  let numbers: { agent: number; own: number };
  beforeAll(async () => {
    demo = await createDemo({ delay: 0 });
    numbers = await demo.pullStore.seed();
  });
  afterAll(async () => {
    demo.factory.close();
    await demo.conversations.close();
    await rm(demo.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  test('nimmt Kommentare nur zu Zeilen an, die im Diff stehen', async () => {
    const { head } = await demo.pulls.get(numbers.agent);
    const send = (line: number) => demo.pulls.review(numbers.agent, { event: 'kommentar', body: '', head, comments: [{ lines: { path: 'src/title.js', from: { side: 'RIGHT', line: 1 }, to: { side: 'RIGHT', line } }, body: 'Fest verdrahtet' }] });
    await expect(send(99)).rejects.toThrow('nicht kommentieren');
    await send(4);
    expect((await demo.pulls.get(numbers.agent)).threads).toMatchObject([{ path: 'src/title.js', body: 'Fest verdrahtet' }]);
  });

  test('merged den Pull Request des Agenten erst nach der Freigabe des gesehenen Stands und ohne Umgehung', async () => {
    const { agent } = numbers;
    const old = (await demo.pulls.get(agent)).head;
    await expect(demo.pulls.merge(agent, old, true)).rejects.toThrow('noch nicht mergen');
    await demo.pulls.review(agent, { event: 'freigeben', body: '', head: old, comments: [] });
    expect((await demo.pulls.get(agent)).merge.way).toBe('freigegeben');

    await demo.pullStore.commit('fix/5-lange-titel', 'nachgeschoben', { 'src/extra.js': 'x\n' });
    await expect(demo.pulls.merge(agent, old, false)).rejects.toThrow('neue Commits');
    await expect(demo.pulls.review(agent, { event: 'freigeben', body: '', head: old, comments: [] })).rejects.toThrow('neue Commits');
    const { head, merge } = await demo.pulls.get(agent);
    expect(merge.way).toBeNull();
    await demo.pulls.review(agent, { event: 'freigeben', body: '', head, comments: [] });
    await demo.pulls.merge(agent, head, true);
    expect(demo.pullStore.merged).toEqual([{ number: agent, head, bypass: false }]);
  });

  test('lässt den eigenen Pull Request nur kommentieren und nur bestätigt als Ausnahme mergen', async () => {
    const { own } = numbers;
    const { head } = await demo.pulls.get(own);
    await expect(demo.pulls.review(own, { event: 'freigeben', body: '', head, comments: [] })).rejects.toThrow('nur kommentieren');
    await expect(demo.pulls.merge(own, head, false)).rejects.toThrow('bestätigte Ausnahme');
    await demo.pulls.merge(own, head, true);
    expect(demo.pullStore.merged.at(-1)).toEqual({ number: own, head, bypass: true });
    await expect(demo.pulls.merge(own, head, true)).rejects.toThrow('ist gemergt');
  });

  test('gibt der KI Beschreibung, Diff und die markierten Zeilen', async () => {
    const detail = await demo.pulls.get(numbers.agent);
    const lines = { path: 'src/title.js', from: { side: 'RIGHT' as const, line: 4 }, to: { side: 'RIGHT' as const, line: 5 } };
    const content = describePull(detail, lines);
    expect(content).toMatchObject({ marked: { label: 'src/title.js, Zeilen 4–5', text: expect.stringMatching(/^\+export function shorten.*\n\+ {2}return/) }, description: expect.stringContaining('Most critical change'), diff: expect.stringContaining('+++ test/title.test.js') });
    const huge = { ...detail, files: [{ ...detail.files[0]!, path: 'gross.txt', patch: `@@ -0,0 +1 @@\n+${'x'.repeat(200_000)}` }, ...detail.files] };
    expect(describePull(huge, lines)).toMatchObject({ diff: expect.stringMatching(/src\/title\.js[\s\S]*Ohne Diff.*gross\.txt$/) });
  });

  test('sagt der KI, wenn der angezeigte Stand nicht mehr vorliegt, und rät keine Zeilen', async () => {
    const at = { side: 'RIGHT' as const, line: 1 };
    const content = await demo.pulls.context(numbers.agent, 'f'.repeat(40), { path: 'src/title.js', from: at, to: at });
    expect(content).toMatchObject({ marked: null, description: expect.stringMatching(/älteren Stand ffffffff, der hier nicht mehr vorliegt[\s\S]*src\/title\.js, Zeilen 1\./) });
  });
});

describe('GitHub', async () => {
  const config = { ...(await loadConfig(join(import.meta.dirname, '../../..'))), repository: { owner: 'o', name: 'r' } };
  const user = (login: string, type = 'User') => ({ login, type });
  function fake(answers: Record<string, unknown>) {
    const sent: { call: string; body: unknown }[] = [];
    const store = new GitHubPullRequests(config, async (args, input) => {
      const path = args.find((arg) => arg.startsWith('repos/'))!.replace('repos/o/r/', '').replace(/[?&]per_page=100$/, '');
      if (input) sent.push({ call: `${args[args.indexOf('--method') + 1]} ${path}`, body: JSON.parse(input) });
      const answer = answers[path];
      if (answer === undefined) throw new Error(`Unerwartet: ${args.join(' ')}`);
      return JSON.stringify(args.includes('--paginate') ? [answer] : Array.isArray(answer) && !path.startsWith('pulls?') ? answer.shift() : answer);
    }, 0);
    return { store, sent };
  }

  test('liest Pflicht-Checks, Stimmrecht und Stellen im Diff', async () => {
    const { store } = fake({
      'pulls/9': { number: 9, title: 'T', html_url: 'u', user: user('a[bot]', 'Bot'), state: 'open', merged_at: null, updated_at: '', head: { ref: 'b', sha: HEAD }, base: { ref: 'main' }, body: null, mergeable: true, rebaseable: false },
      'pulls/9/files': [{ filename: 'x.ts', status: 'renamed', previous_filename: 'y.ts', additions: 1, deletions: 0 }],
      'pulls/9/commits': [{ sha: HEAD, commit: { message: 'feat(#1): T\n\nText' } }],
      'pulls/9/reviews': [
        { user: user('mensch'), submitted_at: '1', body: '', state: 'APPROVED', commit_id: HEAD, author_association: 'OWNER' }, { user: user('fremd'), submitted_at: '2', body: '', state: 'APPROVED', commit_id: HEAD, author_association: 'NONE' },
        { user: user('bot[bot]', 'Bot'), submitted_at: '3', body: '', state: 'APPROVED', commit_id: HEAD, author_association: 'COLLABORATOR' }, { user: user('mensch'), body: '', state: 'PENDING', commit_id: HEAD, author_association: 'OWNER' },
      ],
      'pulls/9/comments': [
        { id: 1, user: user('mensch'), created_at: '1', body: 'a', path: 'x.ts', line: 7, side: 'RIGHT', start_line: 5, start_side: 'LEFT' }, { id: 2, user: null, created_at: '2', body: 'b', path: 'x.ts', line: 7, side: 'RIGHT', in_reply_to_id: 1 },
        { id: 3, user: user('mensch'), created_at: '3', body: 'alt', path: 'x.ts', line: null },
      ],
      'issues/9/comments': [],
      [`commits/${HEAD}/check-runs`]: { check_runs: [{ name: 'test', status: 'completed', conclusion: 'success', html_url: null, app: { id: 1 } }, { name: 'commits', status: 'completed', conclusion: 'success', html_url: null, app: { id: 666 } }] },
      'rules/branches/main': [{ type: 'pull_request', parameters: { required_approving_review_count: 0 } }, { type: 'pull_request', parameters: { required_approving_review_count: 1 } }, { type: 'deletion' }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test', integration_id: 1 }, { context: 'commits', integration_id: 1 }] } }],
    });
    const found = await store.get(9);
    expect(found).toMatchObject({ bot: true, approvals: 1, rebaseable: false, files: [{ kind: 'umbenannt', previousPath: 'y.ts', patch: null }], commits: [{ subject: 'feat(#1): T' }] });
    // Ein gleichnamiger Check einer anderen App erfüllt die Pflicht nicht.
    expect(found.checks.map(({ name, state, required }) => [name, state, required])).toEqual([['commits', 'ausstehend', true], ['test', 'bestanden', true], ['commits', 'bestanden', false]]);
    expect(found.reviews.map((entry) => entry.counts)).toEqual([true, false, false]);
    expect(found.threads).toMatchObject([{ id: 1, lines: { from: { side: 'LEFT', line: 5 }, to: { side: 'RIGHT', line: 7 } }, replies: [{ id: 2, author: 'ghost' }] }, { id: 3, lines: null }]);
  });

  test('sendet Review und Merge für genau den gesehenen Stand', async () => {
    const at = (line: number) => ({ side: 'RIGHT' as const, line });
    const { store, sent } = fake({
      'pulls/9/reviews': {}, 'pulls/9/merge-async': { status: 'pending', details: { message: '', uuid: 'id' } },
      'pulls/9/merge-async/id': [{ status: 'pending', details: { message: '', uuid: 'id' } }, { status: 'merged', details: { message: '' } }, { status: 'failed', details: { message: 'Freigabe fehlt' } }],
    });
    await store.review(9, { event: 'freigeben', body: 'gut', head: HEAD, comments: [{ lines: { path: 'x', from: at(1), to: at(3) }, body: 'a' }, { lines: { path: 'x', from: at(4), to: at(4) }, body: 'b' }] });
    await store.merge(9, HEAD, false);
    await expect(store.merge(9, HEAD, true)).rejects.toThrow('abgelehnt: Freigabe fehlt');
    expect(sent).toEqual([
      { call: 'POST pulls/9/reviews', body: { commit_id: HEAD, event: 'APPROVE', body: 'gut', comments: [{ path: 'x', body: 'a', line: 3, side: 'RIGHT', start_line: 1, start_side: 'RIGHT' }, { path: 'x', body: 'b', line: 4, side: 'RIGHT' }] } },
      { call: 'PUT pulls/9/merge-async', body: { sha: HEAD, merge_method: 'rebase', merge_action: 'direct_merge', bypass_rules: false } },
      { call: 'PUT pulls/9/merge-async', body: { sha: HEAD, merge_method: 'rebase', merge_action: 'direct_merge', bypass_rules: true } },
    ]);
  });
});
