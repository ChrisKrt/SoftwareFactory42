import type { Language } from '@factory/workflow/model';

const KEY = 'factory.sprache';

/** Steht beim Laden fest. Ein Wechsel lädt die Seite neu, deshalb dürfen auch Konstanten `t` benutzen. */
export const language: Language = localStorage.getItem(KEY) === 'en' ? 'en' : 'de';
document.documentElement.lang = language;

/** Beide Sprachen stehen an der Stelle, an der der Text gebraucht wird. */
export const t = (german: string, english: string): string => (language === 'en' ? english : german);
export const locale = t('de-DE', 'en-GB');

/** Ein Wechsel lädt neu. Die Adresse und damit das offene Dokument bleiben. */
export function applyLanguage(next: Language): void {
  if (next === language) return;
  localStorage.setItem(KEY, next);
  window.location.reload();
}
