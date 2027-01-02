import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Jeder Test legt echte Git-Repositories an. Unter Windows dauern die vielen Git-Prozesse länger als die üblichen 5 Sekunden.
  // Auch expect.poll wartet sonst nur 1 Sekunde, und vor jeder Antwort entsteht eine Arbeitskopie.
  test: { testTimeout: 60_000, expect: { poll: { timeout: 30_000 } }, include: ['test/**/*.test.ts'] },
});
