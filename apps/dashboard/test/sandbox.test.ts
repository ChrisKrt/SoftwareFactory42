import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runSandboxed } from '@factory/agent-runtime';
import { DEMO_CONFIG, createDemo } from '../demo/create-demo.ts';
import { GitWorkspace } from '../server/git.ts';

test('führt Tests nur in einer wirksamen Sandbox aus', { timeout: 120_000 }, async () => {
  const { factory, folder, root } = await createDemo({ delay: 0 });
  factory.close();
  // Je nach System scheitert das Schreiben oder landet in einer Wegwerf-Schicht. Entscheidend ist: Außen kommt nichts an.
  const outside = join(homedir(), `.factory-ausbruch-${randomUUID()}.txt`);
  try {
    const workspace = await GitWorkspace.create({ root, worktrees: join(folder, 'worktrees'), branch: 'feature/1-x', commit: 'main', config: DEMO_CONFIG, credentials: async () => ({}) });
    const before = await workspace.head();
    await mkdir(join(workspace.path, 'test'));
    await writeFile(join(workspace.path, 'test/a.test.js'), `import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
test('läuft', () => {});
test('bricht aus', () => { try { writeFileSync(${JSON.stringify(outside)}, 'x'); } catch {} });
`);
    const probe = await runSandboxed({ command: 'echo ok', worktree: workspace.path });
    const run = workspace.runTests(new AbortController().signal);
    if (probe.status !== 'completed') {
      // Ohne Sandbox darf es keinen stillen Ersatz geben.
      await expect(run).rejects.toThrow('Der Testlauf ist gescheitert');
      return;
    }
    expect((await run).cases).toEqual([{ name: 'läuft', status: 'bestanden' }, { name: 'bricht aus', status: 'bestanden' }]);
    await expect(readFile(outside)).rejects.toThrow();
    expect(await workspace.changedFiles(before)).toEqual(['test/a.test.js']);
  } finally {
    await rm(outside, { force: true });
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
