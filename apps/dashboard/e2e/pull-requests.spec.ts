import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((entry) => `${entry.id}: ${entry.nodes.map((node) => node.html).join(' ')}`)).toEqual([]);
}
async function openPull(page: Page, name: RegExp) {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Hauptbereiche' }).getByRole('button', { name: 'Pull Requests' }).click();
  await accessible(page);
  await page.getByRole('navigation', { name: 'Pull Requests' }).getByRole('link', { name }).click();
}

test('hält bei 1024 Pixeln mit Seitenleiste und Chat Review-Knopf und Diff lesbar', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openPull(page, /Lange Titel/);
  await page.getByRole('button', { name: /^Änderungen \d/ }).click();
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const chat = await box(page.getByRole('complementary', { name: 'Chat' }));
  const code = await box(page.getByRole('table', { name: 'Änderungen in src/title.js' }).locator('tr[data-row] .text').first());
  expect(code.width).toBeGreaterThan(280);
  expect(code.x + code.width).toBeLessThanOrEqual(chat.x);
  const review = await box(page.getByRole('button', { name: 'Review', exact: true }));
  expect(review.x + review.width).toBeLessThanOrEqual(chat.x);
  await accessible(page);
});

test('prüft, bespricht, gibt frei und merged den Pull Request des Agenten', async ({ page }) => {
  await openPull(page, /Lange Titel/);
  const panel = page.getByRole('region', { name: 'Stand und Merge' });
  await expect(panel.getByText('Deine Freigabe für den aktuellen Stand fehlt')).toBeVisible();
  await expect(panel.getByRole('button')).toHaveCount(0);
  // HTML aus GitHub wird dargestellt, Kommentare der Vorlage bleiben unsichtbar.
  await page.getByText('Annahmen des Agenten').click();
  await expect(page.getByText('80 Zeichen reichen')).toBeVisible();
  await expect(page.getByText('Kommentare der Vorlage')).toHaveCount(0);
  await accessible(page);

  await page.getByRole('button', { name: /^Änderungen 2/ }).click();
  const diff = page.getByRole('table', { name: 'Änderungen in src/title.js' });
  await diff.getByRole('button', { name: 'Zeile 4 markieren' }).click();
  await diff.getByRole('button', { name: 'Zeile 6 markieren' }).click({ modifiers: ['Shift'] });
  const chat = page.getByRole('complementary', { name: 'Chat' });
  await expect(chat.getByRole('button', { name: /title\.js:4–6/ })).toBeVisible();
  await accessible(page);
  await diff.getByRole('button', { name: 'Mit KI besprechen' }).click();
  await page.keyboard.type('Was kann hier schiefgehen?');
  await page.keyboard.press('Enter');
  await expect(chat.getByLabel('Kontext', { exact: true }).getByRole('link', { name: /PR #\d+ title\.js:4–6/ })).toBeVisible();

  await diff.getByRole('button', { name: 'Kommentieren' }).click();
  await diff.getByLabel('Kommentar zu den Zeilen').fill('Bitte die Grenze benennen.');
  await diff.getByRole('button', { name: 'Für das Review vormerken' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Review (1)' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Bitte die Grenze benennen.')).toBeVisible();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Freigeben' }).click();

  await expect(panel.getByText('Freigegeben von demo-person')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Kommentare und Reviews' }).getByText('Bitte die Grenze benennen.')).toBeVisible();
  await panel.getByRole('button', { name: 'Per Rebase mergen …' }).click();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Jetzt mergen' }).click();
  await expect(panel.getByText('git pull')).toBeVisible();
});

test('markiert gezogenen Text im Diff und kennzeichnet den Merge ohne Freigabe als Ausnahme', async ({ page }) => {
  await openPull(page, /Abhängigkeiten/);
  await page.getByRole('button', { name: /^Änderungen 1/ }).click();
  const diff = page.getByRole('table', { name: 'Änderungen in package.json' });
  const box = async (row: number) => (await diff.locator('tr[data-row] .text').nth(row).boundingBox())!;
  const [first, last] = [await box(0), await box(1)];
  await page.mouse.move(first.x + 30, first.y + 12);
  await page.mouse.down();
  await page.mouse.move(last.x + 120, last.y + 12, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('complementary', { name: 'Chat' }).getByRole('button', { name: /package\.json:−1–1/ })).toBeVisible();

  await page.getByRole('button', { name: 'Übersicht' }).click();
  const panel = page.getByRole('region', { name: 'Stand und Merge' });
  await expect(panel.getByText('Ausnahme:')).toBeVisible();
  await accessible(page);
  await panel.getByRole('button', { name: 'Ohne Freigabe mergen …' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Als Ausnahme mergen' })).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Als Ausnahme mergen' }).click();
  await expect(panel.getByText('git pull')).toBeVisible();
});
