import { expect, test } from 'vitest';
import { specChange } from '../src/index.ts';

const page = (...scenarios: [title: string, measure: string][]) => `# Tempo\n\n${scenarios.map(([title, measure]) => `**Scenario (Q42 quality scenario).** ${title}\n\n> follows [[Q42]]\n\n- **Source.** Person\n- **Measure.** ${measure}\n`).join('\n')}\n**Offen.** Mehr Werte`;

test('findet geänderte, entfernte und neue Qualitätsszenarien', () => {
  const { criteria } = specChange('QR-001.md', page(['Suche', '2 s'], ['Weg', '1'], ['Gleich', '1']), page(['Suche', '1 s'], ['Gleich', '1'], ['Neu', '3']));
  expect(criteria).toEqual([
    { title: 'Suche', before: '- **Source.** Person\n- **Measure.** 2 s', after: '- **Source.** Person\n- **Measure.** 1 s' },
    { title: 'Weg', before: '- **Source.** Person\n- **Measure.** 1', after: null },
    { title: 'Neu', before: null, after: '- **Source.** Person\n- **Measure.** 3' },
  ]);
});
