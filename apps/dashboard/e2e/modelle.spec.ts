import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((entry) => `${entry.id}: ${entry.nodes.map((node) => node.html).join(' ')}`)).toEqual([]);
}

const headers = { 'x-factory': '1' };
// Die Wahl liegt auf dem Server und gälte sonst auch für die folgenden Tests.
test.afterEach(async ({ request }) => { await request.put('/api/models/selection', { headers, data: { use: 'chat', model: 'fusion' } }); });

test('nutzt Copilot Fusion als Voreinstellung und wechselt das Modell im Chat', async ({ page }) => {
  await page.goto('/#/spezifikation/FR-001');
  const chat = page.getByRole('complementary', { name: 'Chat' });
  const model = chat.getByLabel('Modell');
  await expect(model).toHaveValue('fusion');
  await expect(model.getByRole('option', { name: /Copilot Fusion High \(nicht im Copilot-Tarif enthalten\)/ })).toBeDisabled();
  await expect(chat.getByRole('button', { name: 'Senden' })).toBeInViewport({ ratio: 1 });
  await model.selectOption({ label: 'Claude Sonnet 5.6' });
  await expect(page.getByRole('contentinfo', { name: 'Status' })).toContainText('Claude Sonnet 5.6');
  await chat.getByRole('button', { name: 'Neuer Chat' }).click();
  await chat.getByLabel('Nachricht an die KI').fill('Was durchsucht die Suche im Backlog?');
  await chat.getByRole('button', { name: 'Senden' }).click();
  await expect(model).toBeDisabled();
  await expect(chat.locator('li.message[data-from=ki] .author')).toContainText('Claude Sonnet 5.6');
  await expect(model).toBeEnabled();
  // Feature-Läufe behalten ihre eigene Wahl.
  await page.goto('/#/modelle');
  await expect(page.getByRole('main').getByLabel('Modell für diesen Lauf')).toHaveValue('fusion');
});

test('fügt einen eigenen Anbieter hinzu und zeigt den Schlüssel nie wieder', async ({ page }) => {
  const provider = createServer((request, response) => response.writeHead(request.headers.authorization === 'Bearer geheim-4711' ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'gross' }, { id: 'klein' }] })));
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  await page.goto('/');
  await page.getByRole('complementary', { name: 'Chat' }).getByLabel('Modell').selectOption('Modelle verwalten …');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Anbieter hinzufügen' }).click();
  const form = main.getByRole('form', { name: 'Neuer Anbieter' });
  await form.getByLabel('Anbieter').selectOption('Andere mit OpenAI-Schnittstelle');
  await form.getByLabel('Name', { exact: true }).fill('Mein Anbieter');
  await form.getByLabel('Adresse').fill(`http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`);
  await form.getByLabel(/API-Schlüssel/).fill('falsch');
  await form.getByRole('button', { name: 'Modelle abrufen' }).click();
  await expect(form.getByRole('alert')).toHaveText('Der Anbieter lehnt den Schlüssel ab.');
  await form.getByLabel(/API-Schlüssel/).fill('geheim-4711');
  await form.getByRole('button', { name: 'Modelle abrufen' }).click();
  await form.getByRole('button', { name: 'klein' }).click();
  await expect(form.getByLabel(/Modelle, eines je Zeile/)).toHaveValue('klein');
  await accessible(page);
  await form.getByRole('button', { name: 'Speichern' }).click();
  provider.close();

  const model = page.getByRole('complementary', { name: 'Chat' }).getByLabel('Modell');
  await model.selectOption('klein');
  await expect(page.getByRole('contentinfo', { name: 'Status' })).toContainText('klein (Mein Anbieter)');
  await main.getByRole('button', { name: 'Mein Anbieter bearbeiten' }).click();
  await expect(main.getByLabel(/API-Schlüssel/)).toHaveValue('');
  await expect(main.getByLabel(/API-Schlüssel/)).toHaveAttribute('placeholder', /Gespeichert/);
  await main.getByRole('button', { name: 'Abbrechen' }).click();
  await main.getByRole('button', { name: 'Mein Anbieter entfernen' }).click();
  await main.getByRole('button', { name: 'Anbieter und Schlüssel löschen' }).click();
  await expect(main.getByRole('alert')).toContainText('noch für den Chat gewählt');
  await model.selectOption('Copilot Fusion Standard');
  await main.getByRole('button', { name: 'Anbieter und Schlüssel löschen' }).click();
  await expect(main.getByText('Mein Anbieter')).toHaveCount(0);
  await accessible(page);
});
