/**
 * Legt den Browser für Screenshots in node_modules ab: Nur dort kann ihn die Sandbox lesen.
 * Läuft vor dem ersten Agenten. Ohne Browser geht ein Run weiter, sein PR hat dann keine Bilder.
 */
import { spawnSync } from 'node:child_process';

const { status } = spawnSync(process.execPath, ['node_modules/playwright-core/cli.js', 'install', '--only-shell', 'chromium'], {
  stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' }, timeout: 5 * 60_000,
});
if (status !== 0) console.warn('Der Browser für Screenshots fehlt. Pull Requests enthalten dann keine Bilder.');
