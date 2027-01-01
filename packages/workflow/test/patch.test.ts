import { expect, test } from 'vitest';
import { findLines, formatRows, linesLabel, parsePatch } from '../src/patch.ts';

const PATCH = '@@ -3,3 +3,3 @@ function x() {\n gleich\n-alt\n+neu\n ende\n\\ No newline at end of file\n@@ -20 +20,2 @@\n zwei\n+--- kein Kopf';

test('nummeriert die Zeilen beider Stände und merkt sich den Abschnitt', () => {
  expect(parsePatch(PATCH).map(({ kind, old, new: now, hunk }) => [kind, old, now, hunk])).toEqual([
    ['abschnitt', null, null, 1], ['gleich', 3, 3, 1], ['alt', 4, null, 1], ['neu', null, 4, 1], ['gleich', 5, 5, 1], ['hinweis', null, null, 1],
    ['abschnitt', null, null, 2], ['gleich', 20, 20, 2], ['neu', null, 21, 2],
  ]);
});

test('findet markierte Zeilen und benennt entfernte mit Minus', () => {
  const rows = parsePatch(PATCH);
  const lines = { from: { side: 'LEFT' as const, line: 4 }, to: { side: 'RIGHT' as const, line: 5 } };
  const { first, last } = findLines(rows, lines)!;
  expect(formatRows(rows.slice(first, last + 1))).toBe('-alt\n+neu\n ende');
  expect(linesLabel(lines)).toBe('−4–5');
  expect(findLines(rows, { from: lines.to, to: lines.from })).toBeNull();
  expect(findLines(rows, { from: lines.from, to: { side: 'RIGHT', line: 99 } })).toBeNull();
});
