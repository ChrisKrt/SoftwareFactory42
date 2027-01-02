import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((entry) => `${entry.id}: ${entry.nodes.map((node) => node.html).join(' ')}`)).toEqual([]);
}
const area = (page: Page, name: string) => page.getByRole('navigation', { name: 'Hauptbereiche' }).getByRole('button', { name });

test('zeigt den Harness samt Skill und eingebautem Agenten', async ({ page }) => {
  await page.goto('/');
  await area(page, 'Harness').click();
  await expect(page.getByRole('heading', { name: 'Harness', level: 1 })).toBeVisible();
  await accessible(page);
  const tree = page.getByRole('navigation', { name: 'Harness' });
  await tree.getByRole('link', { name: /grill-me/ }).click();
  await expect(page.getByText('Ask the questions one at a time.')).toBeVisible();
  await expect(page.getByRole('main').getByText('wird nicht geladen')).toBeVisible();
  await accessible(page);
  await tree.getByRole('link', { name: /Implementierung/ }).click();
  await expect(page.getByText(/Shell-Befehle nur mit deiner Bestätigung/)).toBeVisible();
  await accessible(page);
});

test('zeigt die Commits und öffnet einen davon', async ({ page }) => {
  await page.goto('/');
  await area(page, 'Git').click();
  const commits = page.getByRole('list', { name: /^Commits auf/ });
  await expect(commits.getByRole('listitem').first()).toBeVisible();
  await accessible(page);
  // Ganz rechts in der Zeile, weit weg vom Titel.
  const row = commits.getByRole('listitem').first();
  const { width, height } = (await row.boundingBox())!;
  await row.click({ position: { x: width - 4, y: height / 2 } });
  const files = page.getByRole('region', { name: 'Geänderte Dateien' });
  await expect(files.getByRole('heading')).toContainText('geändert');
  await accessible(page);
});

test('zeigt einen Workflow als Graph mit den Schritten des gewählten Jobs', async ({ page }) => {
  await page.goto('/');
  await area(page, 'Pipelines').click();
  const graph = page.getByRole('group', { name: 'Ablauf von CI' });
  await expect(graph.getByRole('list', { name: 'Auslöser' }).getByRole('listitem')).toHaveCount(3);
  // Kein Job der CI braucht einen anderen: eine Linie je Auslöser und je Job.
  await expect(graph.locator('svg > path')).toHaveCount(3 + await graph.getByRole('button').count());
  await graph.getByRole('button', { name: /^dashboard/ }).click();
  await expect(page.getByRole('region', { name: 'Schritte von dashboard' }).getByText('npm run test:e2e')).toBeVisible();
  await accessible(page);
});
