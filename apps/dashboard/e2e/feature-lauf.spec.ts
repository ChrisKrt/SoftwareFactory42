import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((entry) => `${entry.id}: ${entry.nodes.map((node) => node.html).join(' ')}`)).toEqual([]);
}

test('führt ein Feature vom Backlog bis zum Pull Request', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (entry) => entry.type() === 'error' && errors.push(entry.text()));

  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Ready' }).getByRole('button')).toHaveCount(4);
  await accessible(page);
  await page.getByRole('button', { name: /Stories suchen und filtern/ }).click();
  await expect(page.getByLabel('Planung')).toHaveValue('mit-review');
  await page.getByLabel('Planung').selectOption('Ohne Plan und Planreview');
  await accessible(page);
  await page.getByRole('button', { name: 'Feature lokal starten' }).click();
  await expect(page.getByRole('list', { name: 'Phasen' }).getByRole('listitem')).toHaveText([/Tests zuerst/, /Implementierung/, /Reviews/, /Pull Request/]);

  await expect(page.getByRole('heading', { name: 'Shell-Befehl erlauben?' })).toBeVisible();
  await expect(page.getByText('node --test')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Erlauben' }).click();
  await expect(page.getByText('node --check src/filter.js')).toBeVisible();
  await page.getByRole('button', { name: 'Erlauben' }).click();

  await expect(page.getByRole('heading', { name: 'Offene Hinweise akzeptieren oder beheben lassen?' })).toBeVisible();
  await page.getByRole('button', { name: 'Runde 1' }).click();
  await expect(page.getByText('Blocker: Suchtext wird als regulärer Ausdruck ausgeführt')).toBeVisible();
  await accessible(page);
  await page.getByLabel('Begründung für die Akzeptanz').fill('Kommt mit dem User Guide');
  await page.getByRole('button', { name: 'Mit Begründung akzeptieren' }).click();

  const pull = page.getByRole('region', { name: 'Pull Request' });
  await expect(pull.getByRole('link', { name: /feat\(#1\): Stories suchen und filtern/ })).toBeVisible();
  await expect(pull.getByText('Rebase and merge')).toBeVisible();
  await expect(pull.getByRole('button')).toHaveCount(0);
  await accessible(page);

  await page.getByRole('link', { name: 'Backlog' }).click();
  await expect(page.getByRole('region', { name: 'In Review' }).getByRole('button')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('legt Tickets an, zeigt fehlendes Refinement und die anderen Ansichten', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Neues Ticket' }).click();
  await page.getByLabel('Titel').fill('Neue Story');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.getByRole('region', { name: 'Backlog' }).getByRole('button', { name: /Neue Story/ }).click();
  await expect(page.getByText('Für „Ready“ fehlt noch:')).toBeVisible();
  await page.getByRole('button', { name: 'Schließen', exact: true }).click();
  for (const view of ['Liste', 'Sprint']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await expect(page.getByRole('button', { name: /Neue Story/ })).toBeVisible();
    await accessible(page);
  }
});

test('durchsucht die Spezifikation und folgt Verweisen', async ({ page }) => {
  await page.goto('/#/spezifikation');
  await page.getByRole('searchbox').fill('Story-Kontext');
  await page.getByRole('link', { name: /FR-003/ }).click();
  await expect(page.getByRole('heading', { name: 'Feature delegieren' })).toBeVisible();
  await accessible(page);
  await page.getByRole('article').getByRole('link', { name: /ISS-005/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Machbarkeit der lokalen Runtime' })).toBeVisible();
});
