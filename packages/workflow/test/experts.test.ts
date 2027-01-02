import { expect, test } from 'vitest';
import { EXPERTS, EXPERT_IDS, LENSES, REVIEW_SKILL, samplePrompts } from '../src/index.ts';

test('jede der zwölf Linsen prüft ein Experte mit Fachwissen, Review-Skill und Schwerpunkt', () => {
  expect(LENSES).toHaveLength(12);
  const prompts = samplePrompts();
  for (const lens of LENSES) {
    const { prompt, phase } = prompts.find((entry) => entry.id === `review-${lens.id}`)!;
    expect(phase).toBe('review');
    for (const part of [EXPERTS[lens.expert].title, EXPERTS[lens.expert].knowledge, REVIEW_SKILL, lens.focus, 'Du hast nur Leserechte']) expect(prompt).toContain(part);
  }
});

test('jeder Experte hat mindestens eine Linse, und Security kommt zuletzt', () => {
  expect(new Set(LENSES.map((lens) => lens.expert))).toEqual(new Set(EXPERT_IDS));
  expect(LENSES.filter((lens) => lens.expert === 'security').map((lens) => lens.id)).toEqual(['security']);
  expect(LENSES.at(-1)!.expert).toBe('security');
});

test('nur das Security-Review verlangt, fehlende Threats zu nennen', () => {
  const asking = samplePrompts().filter((entry) => entry.phase === 'review' && entry.prompt.includes('Nenne jeden Threat')).map((entry) => entry.id);
  expect(asking).toEqual(['review-security']);
});
