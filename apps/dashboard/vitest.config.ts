import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Jeder Test legt echte Git-Repositories an. Unter Windows dauern die vielen Git-Prozesse länger als die üblichen 5 Sekunden.
  test: { testTimeout: 60_000, include: ['test/**/*.test.ts'] },
});
