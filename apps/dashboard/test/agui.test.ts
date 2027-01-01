import { expect, test } from 'vitest';
import type { AGUIEvent } from '@ag-ui/core';
import type { ConversationState } from '@factory/workflow';
import { LiveRun, splitSurfaces, visibleText } from '../server/agui.ts';

test('ein unfertiges Formular und JSON der KI erscheinen nie als Text', () => {
  const answer = 'Wähle:\n\n```a2ui\n{"createSurface":{"components":[]}}\n```\nDanke';
  for (let length = 1; length <= answer.length; length++) expect(visibleText(answer.slice(0, length))).not.toMatch(/a2ui|createSurface/);
  expect(visibleText(answer)).toContain('Danke');

  const json = JSON.stringify({ reply: 'Zeile 1\n"Zitat" 😀 ä', questions: ['geheim'] });
  let before = '';
  for (let length = 1; length <= json.length; length++) {
    const text = visibleText(json.slice(0, length));
    expect(text.startsWith(before)).toBe(true);
    before = text;
  }
  expect(before).toBe('Zeile 1\n"Zitat" 😀 ä');
  expect(visibleText('{"reply": "roher\nUmbruch')).toBe('');
});

test('Formulare bekommen eigene Namen, zu große fallen weg', () => {
  const form = (size = 0) => `\`\`\`a2ui\n${JSON.stringify({ createSurface: { surfaceId: 'x', components: [], x: 'x'.repeat(size) } })}\n\`\`\``;
  const { surfaces, problems, text } = splitSurfaces(`A\n${form()}\n${form()}\n${form(20_000)}`);
  expect(surfaces.map((entry) => (entry.createSurface as { surfaceId: string }).surfaceId)).toEqual(['formular-1', 'formular-2']);
  expect(problems).toHaveLength(1);
  expect(text).toBe('A');
});

test('ein später verbundenes Fenster sieht die Antwort von Anfang an, offene Schritte gelten am Ende als fehlgeschlagen', () => {
  const live = new LiveRun('t', 'r');
  live.on({ type: 'tool', id: '1', name: 'view', input: { path: 'a.md' } });
  live.on({ type: 'text', delta: 'Hallo' });
  const seen: (AGUIEvent | null)[] = [];
  live.subscribe((event) => seen.push(event));
  live.finish({ messages: [], error: 'weg' } as unknown as ConversationState);
  live.on({ type: 'text', delta: 'zu spät' });
  expect(seen.map((event) => event?.type ?? null)).toEqual(['RUN_STARTED', 'TOOL_CALL_START', 'TOOL_CALL_ARGS', 'TOOL_CALL_END', 'TEXT_MESSAGE_START', 'TEXT_MESSAGE_CONTENT', 'TEXT_MESSAGE_END', 'TOOL_CALL_RESULT', 'STATE_SNAPSHOT', 'RUN_ERROR', null]);
  expect(live.steps).toEqual([{ tool: 'view', target: 'a.md', ok: false }]);
});
