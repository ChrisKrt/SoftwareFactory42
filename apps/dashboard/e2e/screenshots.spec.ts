import { expect, test } from '@playwright/test';
import { screenshot } from './screenshot.ts';

test('Backlog', { tag: '@screenshot' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('region', { name: 'Ready' })).toBeVisible();
  await screenshot(page, 'backlog');
});
