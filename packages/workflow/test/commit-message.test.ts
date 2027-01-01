import { expect, test } from 'vitest';
import { closedBy, commitMessage, parseCommit, plainTitle, taskProblems, ticketProblems } from '../src/index.ts';

const commit = { type: 'feat' as const, ticket: 12, title: '[Story] Stories durchsuchen', description: 'Findet\nStories.', tasks: [{ number: 13, title: 'Suche bauen' }, { number: 14, title: 'Tests ergänzen' }] };

test('schreibt Ticket, Beschreibung und Tasks und liest sie wieder', () => {
  const message = commitMessage(commit);
  expect(message).toBe('feat(#12): Stories durchsuchen\n\nFindet Stories.\n\ntask(#13): Suche bauen\ntask(#14): Tests ergänzen');
  expect(parseCommit(`${message}\n\nCo-Authored-By: x <y@z>\n`)).toEqual({ commit: { type: 'feat', ticket: 12, title: 'Stories durchsuchen' }, tasks: commit.tasks, problems: [] });
});

test('entschärft Erwähnungen und Schlüsselwörter, die Issues schließen', () => {
  const message = commitMessage({ ...commit, description: 'Dank @team. Fixes #3, closes: o/r#4, resolves https://github.com/o/r/issues/5', tasks: [{ number: 13, title: 'close #6' }] });
  expect(message).not.toMatch(/@team|(?:fixes|closes|resolves|close):?\s/i);
});

test.each([
  ['ohne Ticket', 'feat: Suche\n\nText\n\ntask(#13): a'],
  ['mit anderem Typ', 'docs(#12): Suche\n\nText\n\ntask(#13): a'],
  ['ohne Beschreibung', 'feat(#12): Suche\n\ntask(#13): a'],
  ['ohne Leerzeile', 'feat(#12): Suche\nText\n\ntask(#13): a'],
  ['ohne Task', 'feat(#12): Suche\n\nText'],
  ['mit Task ohne Nummer', 'feat(#12): Suche\n\nText\n\ntask(#13): a\ntask: b'.replace('task: b', 'task(b): b')],
  ['mit doppelter Task', 'feat(#12): Suche\n\nText\n\ntask(#13): a\ntask(#13): b'],
])('lehnt Commits ab %s', (_name, message) => {
  expect(parseCommit(message).problems).not.toEqual([]);
});

test('vergleicht Commit und Tasks mit ihren Issues', () => {
  const parsed = { type: 'feat' as const, ticket: 12, title: 'Suche' };
  expect(ticketProblems(parsed, { title: '[Story] Suche', type: 'User Story' })).toEqual([]);
  expect(ticketProblems(parsed, { title: 'Suche', type: 'Bug' })).toHaveLength(1);
  expect(ticketProblems(parsed, { title: 'Filter', type: 'Feature' })).toHaveLength(2);
  const task = { number: 13, title: 'a' };
  expect(taskProblems(task, 12, { title: 'a', type: 'Task', parent: 12 })).toEqual([]);
  expect(taskProblems(task, 12, { title: 'b', type: null, parent: 1 })).toHaveLength(3);
});

test('erkennt Tickets, die der Merge schließt', () => {
  expect([...closedBy('- Story: Closes #2\r\n  - Task: closes #3 Titel\nFixes: #4')]).toEqual([2, 3, 4]);
  expect([...closedBy('- Story: #2\n<!-- Closes #3 -->\n```\nCloses #4\n```\n`Closes #5` encloses #6')]).toEqual([]);
  expect([...closedBy('```gherkin\nCloses #4\n```\nCloses #7')]).toEqual([7]);
});

test('entfernt nur das Präfix der Formulare', () => {
  expect(plainTitle('[Chore] Node 24 [LTS]  nutzen')).toBe('Node 24 [LTS] nutzen');
});
