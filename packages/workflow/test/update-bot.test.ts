import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const script = join(import.meta.dirname, '../../../scripts/check-commits.ts');
const folder = mkdtempSync(join(tmpdir(), 'factory-bot-'));
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: folder, encoding: 'utf8' }).trim();

function commit(message: string, files: Record<string, string>): string {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  }
  git('add', '--all');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
}

const workflow = (version: string, extra = '') => `jobs:\n  test:\n    steps:\n      - uses: actions/checkout@${version}\n${extra}`;

/** Was GitHub über Pull Request und Commit sagt. */
let github = { pullAuthor: 'dependabot[bot]', author: 'dependabot[bot]', verified: true };
const server = createServer((request, response) => {
  const { pullAuthor, author, verified } = github;
  response.setHeader('content-type', 'application/json');
  if (request.url!.includes('/pulls/')) return response.end(JSON.stringify({ body: null, user: { login: pullAuthor } }));
  response.end(JSON.stringify({ author: { login: author }, commit: { verification: { verified } } }));
});

let base: string;
beforeAll(async () => {
  git('init', '-q');
  base = commit('Anfang', { 'package.json': '{}\n', 'package-lock.json': '{}\n', 'apps/a/package.json': '{}\n', '.github/workflows/ci.yml': workflow('v4') });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterAll(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function check(files: Record<string, string>, says: Partial<typeof github> = {}): Promise<{ code: number; output: string }> {
  github = { pullAuthor: 'dependabot[bot]', author: 'dependabot[bot]', verified: true, ...says };
  git('checkout', '-q', '--detach', base);
  const head = commit('Bump something from 1 to 2', files);
  const env = { ...process.env, GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, GITHUB_TOKEN: '' };
  return new Promise((resolve) => {
    execFile(process.execPath, [script, base, head, '1'], { cwd: folder, env }, (error, stdout, stderr) => resolve({ code: error ? 1 : 0, output: stdout + stderr }));
  });
}

const update = { 'package.json': '{"a":2}\n', 'package-lock.json': '{"a":2}\n', 'apps/a/package.json': '{"a":2}\n', '.github/workflows/ci.yml': workflow('v5') };

describe('Aktualisierungen von Dependabot in der Prüfung der Commits', () => {
  test('bestehen ohne Ticket', async () => {
    expect(await check(update)).toMatchObject({ code: 0, output: expect.stringContaining('✓') });
  });

  test('derselbe Commit eines anderen Kontos schlägt fehl', async () => {
    for (const says of [{ author: 'jemand' }, { pullAuthor: 'jemand' }]) {
      expect(await check(update, says)).toMatchObject({ code: 1, output: expect.stringContaining('Die erste Zeile braucht die Form') });
    }
  });

  test('ohne bestätigte Signatur schlagen sie fehl', async () => {
    expect(await check(update, { verified: false })).toMatchObject({ code: 1, output: expect.stringContaining('Signatur') });
  });

  test('dürfen nur Manifest- und Lockdateien ändern', async () => {
    const result = await check({ ...update, 'scripts/x.ts': 'x\n' });
    expect(result).toMatchObject({ code: 1, output: expect.stringContaining('nicht scripts/x.ts') });
  });

  test('dürfen in Workflows nur die Version hinter uses ändern', async () => {
    for (const extra of ['      - run: curl example.invalid\n', '      - uses: actions/setup-node@v4\n        with: { token: x }\n']) {
      expect(await check({ '.github/workflows/ci.yml': workflow('v5', extra) })).toMatchObject({ code: 1, output: expect.stringContaining('uses:') });
    }
  });
});
