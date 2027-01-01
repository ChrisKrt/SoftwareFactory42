import { defineConfig } from '@playwright/test';

const port = 4299;
/** scripts/screenshots.ts startet die Demo selbst: In der Sandbox unter Windows kann Playwright sie nicht beenden. */
const demo = process.env.SCREENSHOT_FOLDER ? {} : { webServer: { command: 'node apps/dashboard/demo/main.ts', url: `http://localhost:${port}`, env: { PORT: String(port), DEMO_DELAY: '120' } } };

export default defineConfig({
  testDir: 'apps/dashboard/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${port}`, locale: 'de-DE', viewport: { width: 1180, height: 820 } },
  ...demo,
});
