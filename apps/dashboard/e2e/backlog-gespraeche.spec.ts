import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((entry) => `${entry.id}: ${entry.nodes.map((node) => node.html).join(' ')}`)).toEqual([]);
}

// Läuft vor feature-lauf.spec.ts: Danach ist Feature #1 in Arbeit und nimmt keine neuen Stories mehr an.
test('arbeitet eine Story ohne Prompt aus, der Security-Experte schreibt mit, erst die Person übernimmt', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByRole('link', { name: /Suche speichern/ }).click();
  const chat = page.getByRole('complementary', { name: 'Chat' });
  await expect(chat.getByLabel('Agent', { exact: true })).toHaveValue('refinement');
  await accessible(page);
  await main.getByRole('button', { name: 'Ausarbeiten lassen' }).click();

  await chat.getByRole('button', { name: 'Empfehlung übernehmen' }).click();
  await expect(chat.getByLabel('Nachricht an die KI')).toHaveValue(/eigenen Namen/);
  await chat.getByRole('button', { name: 'Senden' }).click();
  const proposals = chat.getByRole('list', { name: 'Vorschläge' });
  await expect(proposals.getByRole('listitem')).toHaveCount(2);
  await expect(proposals.getByText('Abuse Stories und Threat Model: Security-Experte')).toHaveCount(2);
  await accessible(page);
  await expect(main.getByRole('heading', { name: 'Threat Model' })).toHaveCount(0);
  await chat.getByRole('button', { name: 'Alle übernehmen' }).click();
  await expect(proposals.getByRole('status').filter({ hasText: 'Übernommen' })).toHaveCount(2);
  await expect(main.getByRole('heading', { name: 'Threat Model' })).toBeVisible();
  await accessible(page);

  const status = main.getByLabel('Status');
  await status.selectOption('Ready');
  await expect(status).toHaveValue('Ready');
  // Zurück in den Ausgangszustand, den feature-lauf.spec.ts erwartet.
  await status.selectOption('Backlog');
  await expect(status).toHaveValue('Backlog');

  // Eine Markierung im Threat Model wechselt zum Security-Experten.
  await main.getByText(/Skripte im Namen: Namen nur als Text/).click({ clickCount: 3 });
  await expect(chat.getByLabel('Agent', { exact: true })).toHaveValue('security');
  await expect(chat.getByRole('group', { name: 'Kontext der nächsten Nachricht' }).getByText('#4 Threat Model')).toBeVisible();
  await chat.getByLabel('Nachricht an die KI').fill('Was fehlt hier?');
  await page.keyboard.press('Enter');
  await expect(chat.locator('li.message[data-from=ki] .author').last()).toContainText('Security-Experte');
  await accessible(page);
});

test('behält je Seite Gespräch und nicht abgeschickte Eingabe, auch nach dem Neuladen', async ({ page }) => {
  const chat = page.getByRole('complementary', { name: 'Chat' });
  const input = chat.getByLabel('Nachricht an die KI');
  const agent = chat.getByLabel('Agent', { exact: true });
  await page.goto('/#/tickets/5');
  await input.fill('Was ist hier offen?');
  await input.press('Enter');
  await expect(chat.locator('li.message[data-from=ki]')).toHaveCount(1);
  await input.fill('Angefangene Frage');

  await page.goto('/#/spezifikation/CC-001');
  await expect(agent).toHaveValue('spezifikation');
  await expect(input).toHaveValue('');
  await expect(chat.locator('li.message')).toHaveCount(0);
  await input.fill('Andere Frage');
  await page.goto('/#/tickets/5');
  await expect(input).toHaveValue('Angefangene Frage');
  await expect(chat.getByText('Was ist hier offen?').first()).toBeVisible();
  await page.reload();
  await expect(input).toHaveValue('Angefangene Frage');
  await expect(chat.getByText('Was ist hier offen?').first()).toBeVisible();

  // Der Verlauf führt zurück zur Ansicht des Gesprächs.
  await page.goto('/#/spezifikation/CC-001');
  await expect(input).toHaveValue('Andere Frage');
  await chat.getByRole('button', { name: 'Verlauf' }).click();
  await chat.getByRole('button', { name: /#5.*Was ist hier offen/ }).click();
  await expect(page).toHaveURL(/#\/tickets\/5$/);
  await expect(chat.locator('li.message')).toHaveCount(2);
});

test('sortiert die Inbox vor und entscheidet am Vorschlag', async ({ page }) => {
  await page.goto('/#/inbox');
  const main = page.getByRole('main');
  const chat = page.getByRole('complementary', { name: 'Chat' });
  await expect(chat.getByLabel('Agent', { exact: true })).toHaveValue('inbox');
  await main.getByRole('button', { name: 'Inbox vorsortieren' }).click();
  const duplicates = main.getByRole('region', { name: 'Duplikat' });
  await expect(duplicates.getByText('Dieselbe Suche beschreibt schon #2.')).toBeVisible();
  await expect(main.getByRole('region', { name: 'Offene Frage' }).getByRole('button', { name: 'Übernehmen' })).toHaveCount(0);
  await accessible(page);
  await duplicates.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(duplicates).toHaveCount(0);
  await main.getByRole('region', { name: 'Chore' }).getByRole('button', { name: 'Verwerfen' }).click();
  await expect(main.getByRole('region', { name: 'Ohne Vorschlag' })).toBeVisible();
  await accessible(page);
});

test('fragt zu markierten Zeilen, entscheidet im Formular und legt das Ergebnis in die Inbox', async ({ page }) => {
  await page.goto('/#/spezifikation/FR-001');
  const chat = page.getByRole('complementary', { name: 'Chat' });
  const context = chat.getByRole('group', { name: 'Kontext der nächsten Nachricht' });
  await expect(context.getByRole('button', { name: 'FR-001', exact: true })).toBeVisible();
  await page.getByRole('article').getByText(/Das Dashboard bedient genau ein/).click({ clickCount: 3 });
  await expect(context.getByRole('button', { name: /FR-001:\d+/ })).toBeVisible();
  const input = chat.getByLabel('Nachricht an die KI');
  await input.fill('#CC-001');
  await accessible(page);
  await input.press('Enter');
  await expect(context.getByRole('button', { name: 'CC-001 entfernen' })).toBeVisible();

  await input.fill('Was durchsucht die Suche im Backlog?');
  await input.press('Enter');
  const question = chat.locator('.message[data-from=person]').first();
  await expect(question.getByRole('link', { name: /FR-001:\d+/ })).toBeVisible();
  await expect(question.getByRole('link', { name: 'CC-001' })).toBeVisible();
  const form = chat.getByRole('group', { name: 'Formular der KI' });
  await expect(form.getByRole('button', { name: 'Entscheidung senden' })).toBeInViewport();
  await expect(chat.getByRole('img', { name: /Diagramm/ })).toBeVisible();
  await accessible(page);
  await form.getByLabel('Begründung').fill('Kurze Trefferliste');
  await form.getByRole('button', { name: 'Entscheidung senden' }).click();
  await expect(chat.getByText('Kurze Trefferliste').last()).toBeVisible();
  await expect(chat.getByText(/Verstanden, das halte ich so fest/)).toBeVisible();
  await expect(form).toHaveAttribute('inert', '');

  // Nach dem Neuladen ist das Gespräch noch da.
  await page.reload();
  await expect(chat.getByText(/Verstanden, das halte ich so fest/)).toBeVisible();
  await input.fill('Mach daraus ein Ticket.');
  await input.press('Enter');
  const draft = chat.getByRole('list', { name: 'Vorschläge' }).getByRole('listitem');
  await expect(draft.getByLabel('Beschreibung')).toHaveValue(/nur offene Tickets/);
  await draft.getByLabel('Titel').fill('Umfang der Suche festlegen');
  await accessible(page);
  await draft.getByRole('button', { name: 'In die Inbox legen' }).click();
  await expect(draft.getByRole('status').getByRole('link', { name: /#\d+/ })).toBeVisible();
  await chat.getByRole('button', { name: 'Verlauf' }).click();
  await expect(chat.getByRole('button', { name: /Was durchsucht die Suche/ })).toBeVisible();
  await accessible(page);
});

test('übernimmt ein Ticket aus der Inbox und lehnt ein anderes mit Begründung ab', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('region', { name: 'Ready' })).toBeVisible();
  await expect(main.getByText('Soll die Suche auch Kommentare finden?')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Hauptbereiche' }).getByRole('button', { name: /^Inbox/ }).click();
  await main.getByRole('button', { name: 'Neues Ticket' }).click();
  await page.getByRole('dialog').getByLabel('Titel').fill('Brauchen wir einen Export?');
  await page.getByRole('dialog').getByRole('button', { name: 'Anlegen' }).click();
  await expect(main.getByRole('link', { name: /Brauchen wir einen Export/ })).toBeVisible();
  await accessible(page);

  await main.getByRole('link', { name: /Soll die Suche auch Kommentare/ }).click();
  const decision = main.getByRole('region', { name: 'Entscheidung' });
  await decision.getByLabel('Typ').selectOption('Chore');
  await accessible(page);
  await decision.getByRole('button', { name: 'Ins Backlog übernehmen' }).click();
  await expect(main.getByLabel('Status')).toHaveValue('Backlog');

  await page.goto('/#/inbox');
  await expect(main.getByRole('link', { name: /Soll die Suche auch Kommentare/ })).toHaveCount(0);
  await main.getByRole('link', { name: /Brauchen wir einen Export/ }).click();
  await decision.getByRole('button', { name: 'Ablehnen …' }).click();
  await decision.getByLabel('Begründung').fill('Kein Bedarf.');
  await accessible(page);
  await decision.getByRole('button', { name: 'Mit Begründung ablehnen' }).click();
  await expect(decision).toHaveCount(0);
  await page.goto('/#/inbox');
  await expect(main.getByRole('link', { name: /Brauchen wir einen Export/ })).toHaveCount(0);
});

// Die Sprache liegt auf dem Server und gälte sonst auch für die folgenden Tests.
test.afterEach(async ({ request }) => { await request.put('/api/language', { headers: { 'x-factory': '1' }, data: { language: 'de' } }); });

test('schaltet Sprache und Farben um und bedient sich mit der Tastatur', async ({ page }) => {
  await page.goto('/#/spezifikation/DIA-001');
  await expect(page.getByRole('article').getByRole('img', { name: /Diagramm/ })).toBeVisible();
  await page.getByRole('button', { name: 'Dunkle Farben' }).click();
  await expect(page.getByRole('main')).toHaveCSS('background-color', 'rgb(31, 31, 31)');
  await accessible(page);
  await page.getByRole('button', { name: 'Quelltext', exact: true }).first().click();
  await expect(page.getByRole('article').locator('.shiki')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Oberfläche auf Englisch umstellen' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('navigation', { name: 'Main areas' }).getByRole('button', { name: 'Specification' })).toBeVisible();

  await page.keyboard.press('Control+p');
  await page.getByRole('combobox', { name: 'Search for a page, ticket, pull request or run' }).fill('fr-002');
  // Nach dem Sprachwechsel lädt die Seite neu, die Treffer kommen erst mit der Seitenliste.
  await expect(page.getByRole('option', { name: /FR-002/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Spezifikation nutzen' })).toBeVisible();
  await page.keyboard.press('Control+Alt+b');
  await expect(page.getByRole('complementary', { name: 'Chat' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch the interface to German' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});
