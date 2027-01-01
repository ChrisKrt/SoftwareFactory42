import { scenariosIn } from '@factory/workflow';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { Specification } from '../server/spec.ts';

const root = join(import.meta.dirname, '../../..');

test('Feature-Seiten der Spezifikation haben keine Akzeptanzkriterien', async () => {
  const pages = await new Specification(root).search('');
  const features: string[] = [];
  const wrong: string[] = [];
  for (const { id, path } of pages.filter((entry) => entry.type === 'functional-requirement')) {
    const text = await readFile(join(root, path), 'utf8');
    if (!/^level:\s*(?:epic|feature)\s*$/m.test(text)) continue;
    features.push(id);
    if (scenariosIn(text).length || /^#+\s*(?:Acceptance criteria|Akzeptanzkriterien)/im.test(text)) wrong.push(id);
  }
  expect(features).not.toEqual([]);
  expect(wrong, 'Akzeptanzkriterien gehören in User Stories, siehe sys42/custom/conventions.md').toEqual([]);
});
