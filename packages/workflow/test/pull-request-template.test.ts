import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { FEATURE_PLACEHOLDERS, LANGUAGES, placeholders, templatePath, templateProblems } from '../src/index.ts';

const read = (type: 'feature' | 'bug' | 'chore', language: 'de' | 'en') => readFileSync(new URL(`../../../${templatePath(type, language)}`, import.meta.url), 'utf8');

test.each(LANGUAGES)('hat auf %s Vorlagen für Features, Bugs und Chores', (language) => {
  expect(templateProblems(read('feature', language))).toEqual([]);
  expect(placeholders(read('bug', language))).toEqual(['beschreibung', 'kriterium', ...FEATURE_PLACEHOLDERS.slice(1)]);
  expect(placeholders(read('chore', language))).toEqual(FEATURE_PLACEHOLDERS.filter((name) => name !== 'screenshots'));
});

test('nennt fehlende und unbekannte Platzhalter', () => {
  expect(templateProblems(read('feature', 'de').replace('factory:annahmen', 'factory:anahmen'))).toEqual(['Der Platzhalter „factory:annahmen“ fehlt.', 'Der Platzhalter „factory:anahmen“ ist unbekannt.']);
});
