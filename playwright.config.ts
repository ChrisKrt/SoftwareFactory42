import { defineConfig } from '@playwright/test';

const port = 4299;

export default defineConfig({
  testDir: 'apps/dashboard/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${port}`, locale: 'de-DE', viewport: { width: 1180, height: 820 } },
  webServer: { command: 'node apps/dashboard/demo/main.ts', url: `http://localhost:${port}`, env: { PORT: String(port), DEMO_DELAY: '120' } },
});
