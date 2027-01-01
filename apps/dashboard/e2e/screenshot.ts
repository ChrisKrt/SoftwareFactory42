import { join } from 'node:path';
import type { Page } from '@playwright/test';

/** Legt ein Bild für die Beschreibung des PR ab. Ohne scripts/screenshots.ts bleibt nur der Test. name: a-z, 0-9 und Bindestrich. */
export async function screenshot(page: Page, name: string): Promise<void> {
  const folder = process.env.SCREENSHOT_FOLDER;
  await page.screenshot({ animations: 'disabled', ...(folder ? { path: join(folder, `${name}.png`) } : {}) });
}
