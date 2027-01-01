import { discussionPrompt, notePrompt, refinementPrompt } from './conversation-prompts.ts';
import { LENSES } from './lenses.ts';
import type { Ticket } from './model.ts';
import type { AgentPhase } from './ports.ts';
import { implementationPrompt, planPrompt, planReviewPrompt, reviewPrompt, testsPrompt } from './prompts.ts';

const ticket = (number: number, type: 'Feature' | 'User Story', parent: number | null): Ticket => ({
  number, type, parent, title: '…', body: '…', url: '', status: 'Ready', open: true, labels: [], assignees: [], sprint: null,
});

/** Die Aufträge aller eingebauten Agenten, erzeugt von denselben Funktionen wie im Lauf, mit „…“ an Stelle echter Inhalte. */
export function samplePrompts(): { id: string; title: string; phase: AgentPhase; prompt: string }[] {
  const feature = ticket(1, 'Feature', null);
  const story = ticket(2, 'User Story', 1);
  const assignment = { feature, stories: [story], criteria: [{ id: '#2.1', story: 2, title: '…', gherkin: '…', test: null, status: null }], baseCommit: '…', decisions: [], language: 'de' as const };
  return [
    { id: 'planung', title: 'Planung', phase: 'planung', prompt: planPrompt(assignment, null, []) },
    { id: 'planreview', title: 'Planreview', phase: 'planreview', prompt: planReviewPrompt(assignment, '…') },
    { id: 'tests', title: 'Akzeptanztests', phase: 'tests', prompt: testsPrompt(assignment, '…', '…', []) },
    { id: 'implementierung', title: 'Implementierung', phase: 'implementierung', prompt: implementationPrompt(assignment, story, null, '…', '…', '…', [], []) },
    ...LENSES.map((lens) => ({ id: `review-${lens.id}`, title: `Review: ${lens.title}`, phase: 'review' as const, prompt: reviewPrompt(assignment, lens, '…', '…') })),
    { id: 'refinement', title: 'Refinement', phase: 'refinement', prompt: refinementPrompt(story, [feature, story], []) },
    { id: 'chat', title: 'Chat', phase: 'diskussion', prompt: discussionPrompt([], []) },
    { id: 'notiz', title: 'Notiz', phase: 'diskussion', prompt: notePrompt([], []) },
  ];
}
