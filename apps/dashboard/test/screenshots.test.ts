import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runSandboxed } from '@factory/agent-runtime';
import { loadConfig } from '../server/config.ts';
import { readImages } from '../server/git.ts';

const root = join(import.meta.dirname, '../../..');

// Nur in der CI: Der Test lädt einen Browser nach node_modules.
test.skipIf(!process.env.CI)('nimmt Bilder der echten Oberfläche in der Sandbox auf', { timeout: 300_000 }, async ({ skip }) => {
  const probe = await runSandboxed({ command: 'echo ok', worktree: root });
  if (probe.status !== 'completed') skip('Hier gibt es keine wirksame Sandbox.');
  spawnSync(process.execPath, ['scripts/browser.ts'], { cwd: root });
  const name = `.factory-${randomUUID()}`;
  await mkdir(join(root, name));
  try {
    const { screenshotCommand } = await loadConfig(root);
    const result = await runSandboxed({ command: screenshotCommand!.replace('{folder}', name), worktree: root, signal: AbortSignal.timeout(200_000) });
    const images = [...(await readImages(join(root, name))).keys()];
    expect({ images, code: result.exitCode, output: result.exitCode === 0 ? '' : result.output || result.error }).toEqual({ images: ['backlog'], code: 0, output: '' });
  } finally {
    await rm(join(root, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
