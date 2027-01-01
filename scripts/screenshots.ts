/**
 * Nimmt Bilder für die Beschreibung eines Pull Requests auf: node scripts/screenshots.ts <Ordner>
 *
 * Es laufen alle Browsertests unter apps/dashboard/e2e mit dem Tag @screenshot, gegen die Demo mit erfundenen Daten.
 * Ein Bild ergänzen: einen Test mit { tag: '@screenshot' } schreiben, den Zustand herstellen und
 * `await screenshot(page, 'name')` aus e2e/screenshot.ts aufrufen. Das Beispiel steht in e2e/screenshots.spec.ts.
 *
 * Läuft in der Sandbox. Unter Windows sperrt sie echte Pfade, Git-Shell und taskkill, daher die Umwege unten.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const folder = process.argv[2];
if (!folder) throw new Error('Aufruf: node scripts/screenshots.ts <Ordner>');

const env = { ...process.env, SCREENSHOT_FOLDER: resolve(folder), ...(existsSync('node_modules/playwright-core/.local-browsers') ? { PLAYWRIGHT_BROWSERS_PATH: '0' } : {}) };
const run = (script: string, ...args: string[]) => {
  const { status, error } = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env, timeout: 2 * 60_000 });
  if (error) console.error(`${script}: ${error.message}`);
  return status ?? 1;
};

let code = run('node_modules/vite/bin/vite.js', 'build', 'apps/dashboard/web', '--configLoader', 'native', '--logLevel', 'warn');
if (code === 0) {
  const demo = spawn(process.execPath, ['apps/dashboard/demo/main.ts'], { stdio: 'inherit', env: { ...env, PORT: '4299', DEMO_DELAY: '120', DEMO_SANDBOXED: '1' } });
  const ready = async () => {
    for (let attempt = 0; attempt < 120 && demo.exitCode === null; attempt += 1) {
      if (await fetch('http://localhost:4299').then(({ ok }) => ok, () => false)) return true;
      await wait(250);
    }
    return false;
  };
  code = (await ready()) ? run('node_modules/@playwright/test/cli.js', 'test', '--grep', '@screenshot', '--trace', 'off') : 1;
  demo.kill();
}
process.exit(code);
