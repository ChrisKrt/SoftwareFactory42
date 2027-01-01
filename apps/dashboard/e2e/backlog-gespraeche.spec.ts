import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((entry) => `${entry.id}: ${entry.nodes.map((node) => node.html).join(' ')}`)).toEqual([]);
}

// Läuft vor feature-lauf.spec.ts: Danach ist Feature #1 in Arbeit und nimmt keine neuen Stories mehr an.
test('refinert eine Story im Gespräch bis „Ready“', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Suche speichern/ }).click();
  await page.getByRole('button', { name: 'Mit KI refinen …' }).click();
  await accessible(page);
  await page.getByRole('button', { name: 'Refinement starten' }).click();

  await page.getByRole('button', { name: 'Empfehlung übernehmen' }).click();
  await accessible(page);
  await expect(page.getByLabel('Deine Nachricht')).toHaveValue(/eigenen Namen/);
  await page.getByRole('button', { name: 'Senden' }).click();
  await expect(page.getByRole('list', { name: 'Geänderte Tickets' }).getByRole('link')).toHaveCount(2);
  await expect(page.getByText('Vollständig für „Ready“')).toBeVisible();
  await accessible(page);

  await page.getByRole('region', { name: 'Tickets im Refinement' }).getByRole('button', { name: /Suche speichern/ }).click();
  await page.getByLabel('Status').selectOption('Ready');
  await expect(page.getByLabel('Status')).toHaveValue('Ready');
  // Zurück in den Ausgangszustand, den feature-lauf.spec.ts erwartet.
  await page.getByLabel('Status').selectOption('Backlog');
  await expect(page.getByLabel('Status')).toHaveValue('Backlog');
  await page.getByRole('button', { name: 'Schließen', exact: true }).click();
  await page.getByRole('button', { name: 'Refinement beenden' }).click();
  await expect(page.getByLabel('Deine Nachricht')).toHaveCount(0);
});

test('diskutiert eine Seite und reicht das Ergebnis als Notiz ein', async ({ page }) => {
  await page.goto('/#/spezifikation/FR-001');
  await page.getByLabel('Deine Frage oder These').fill('Was durchsucht die Suche im Backlog?');
  await accessible(page);
  await page.getByRole('button', { name: 'Diskussion starten' }).click();
  await expect(page.getByText('Quellen:').getByRole('link', { name: 'CC-001' })).toBeVisible();
  await page.getByRole('button', { name: 'Notiz entwerfen' }).click();
  await expect(page.getByLabel('Notiz')).toHaveValue(/nur offene Tickets/);
  await accessible(page);
  await page.getByRole('button', { name: 'Als Pull Request einreichen' }).click();
  await expect(page.getByRole('region', { name: 'Ergebnis' }).getByRole('link', { name: /Pull Request #/ })).toBeVisible();
  await page.getByRole('link', { name: 'Gespräche' }).click();
  await expect(page.getByRole('link', { name: /Diskussion FR-001/ })).toBeVisible();
});
