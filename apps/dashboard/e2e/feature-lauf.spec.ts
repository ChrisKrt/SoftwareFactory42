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
  await expect(page.getByRole('region', { name: 'Ready' }).getByRole('link')).toHaveCount(4);
  await accessible(page);
  await page.getByRole('main').getByRole('link', { name: /Feature #1 Stories suchen und filtern/ }).click();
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
  await expect(pull.getByText('freizugeben und zu mergen')).toBeVisible();
  await expect(pull.getByRole('button')).toHaveCount(0);
  await accessible(page);

  await page.goto('/#/backlog');
  await expect(page.getByRole('region', { name: 'In Review' }).getByRole('link')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('lässt einen Bug erst mit Zuordnung auf „Ready“', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Neues Ticket' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Typ').selectOption('Bug');
  await dialog.getByLabel('Titel').fill('Filter vergisst Sprint');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await page.getByRole('main').getByRole('region', { name: 'Backlog' }).getByRole('link', { name: /Filter vergisst Sprint/ }).click();
  const status = page.getByRole('main').getByRole('combobox', { name: 'Status' });
  await expect(page.getByText(/nennt weder eine User Story/)).toBeVisible();
  await expect(status).toBeDisabled();
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Beschreibung').fill('### Verletzt: User Story oder Qualitätsanforderung\n\n- #3');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/nennt weder eine User Story/)).toBeHidden();
  await status.selectOption('Ready');
  await expect(status).toHaveValue('Ready');
  // Andere Tests zählen die Tickets auf „Ready“.
  await status.selectOption('Backlog');
  await expect(status).toHaveValue('Backlog');
});

test('legt Tickets an, zeigt fehlendes Refinement und die anderen Ansichten', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Neues Ticket' }).click();
  await page.getByRole('dialog').getByLabel('Titel').fill('Neue Story');
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await page.getByRole('main').getByRole('region', { name: 'Backlog' }).getByRole('link', { name: /Neue Story/ }).click();
  await expect(page.getByText('Für „Ready“ fehlt noch:')).toBeVisible();
  await page.goto('/#/backlog');
  for (const view of ['Liste', 'Sprint']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await expect(page.getByRole('main').getByRole('link', { name: /Neue Story/ })).toBeVisible();
    await accessible(page);
  }
});

test('durchsucht die Spezifikation und folgt Verweisen', async ({ page }) => {
  await page.goto('/#/spezifikation');
  await page.getByLabel('Spezifikation durchsuchen').fill('Story-Kontext');
  await page.getByRole('navigation', { name: 'Seiten' }).getByRole('link', { name: /FR-003/ }).click();
  await expect(page.getByRole('heading', { name: 'Feature delegieren' })).toBeVisible();
  await accessible(page);
  await page.getByRole('article').getByRole('link', { name: /BB-003/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Lokale Agentenruntime' })).toBeVisible();
});
