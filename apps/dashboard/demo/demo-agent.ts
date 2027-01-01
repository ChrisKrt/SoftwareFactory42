import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { AgentRuntime, AgentTask } from '@factory/workflow';
import { storyBody } from './story-body.ts';

const SETUP = `import assert from 'node:assert/strict';
import { test } from 'node:test';

// Das Modul entsteht erst nach dem Test first Gate, deshalb wird es im Test geladen.
const load = () => import('../src/filter.js');
const stories = [
  { title: 'Board anzeigen', sprint: 'Sprint 1' },
  { title: 'Run verfolgen', sprint: 'Sprint 2' },
];
`;

const SEARCH_TESTS = `${SETUP}
test('zeigt nur Stories mit dem Suchwort', async () => {
  const { search } = await load();
  assert.deepEqual(search(stories, 'run').map((story) => story.title), ['Run verfolgen']);
});

test('zeigt ohne Treffer eine leere Liste', async () => {
  const { search } = await load();
  assert.deepEqual(search(stories, 'xyz'), []);
});
`;

const SPRINT_TESTS = `${SETUP}
test('zeigt nur Stories des gewählten Sprints', async () => {
  const { bySprint } = await load();
  assert.deepEqual(bySprint(stories, 'Sprint 1').map((story) => story.title), ['Board anzeigen']);
});
`;

const UNSAFE = `export const search = (stories, text) => stories.filter((story) => new RegExp(text, 'i').test(story.title));
`;

const BY_SPRINT = `
export const bySprint = (stories, sprint) => stories.filter((story) => story.sprint === sprint);
`;

const SAFE = `export function search(stories, text) {
  const wanted = text.toLowerCase();
  return stories.filter((story) => story.title.toLowerCase().includes(wanted));
}
`;

/**
 * Drehbuch statt KI. Dateien, Commits und Testläufe sind echt, nur die Antworten stehen fest.
 * Der Ablauf zeigt je einen Umlauf im Planreview und in der Review-Schleife.
 */
export class DemoAgent implements AgentRuntime {
  readonly name = 'Demo-Drehbuch (keine KI)';
  readonly #delay: number;

  constructor(delay: number) {
    this.#delay = delay;
  }

  async unavailable() {
    return undefined;
  }

  async run(task: AgentTask): Promise<unknown> {
    await wait(this.#delay * (0.5 + Math.random()), undefined, { signal: task.signal });
    const write = async (file: string, content: string) => {
      await mkdir(dirname(join(task.worktree, file)), { recursive: true });
      await writeFile(join(task.worktree, file), content);
    };
    const finding = { severity: 'hinweis', detail: '', file: null, line: null, relatesTo: '#1', evidence: 'belegt' };

    switch (task.phase) {
      case 'planung':
        return { plan: `1. Tests für Suche und Sprintfilter\n2. Modul src/filter.js${task.prompt.includes('Leere Trefferliste') ? '\n3. Leere Trefferliste abdecken' : ''}`, openDecisions: [] };
      case 'planreview':
        return { findings: task.prompt.includes('3. Leere Trefferliste') ? [] : [{ ...finding, severity: 'blocker', title: 'Leere Trefferliste fehlt im Plan', detail: 'Ein Kriterium verlangt den Fall ohne Treffer.' }] };
      case 'tests':
        await write('test/search.test.js', SEARCH_TESTS);
        await write('test/sprint.test.js', SPRINT_TESTS);
        return { tests: [
          { criterion: '#2-AK1', file: 'test/search.test.js', name: 'zeigt nur Stories mit dem Suchwort' },
          { criterion: '#2-AK2', file: 'test/search.test.js', name: 'zeigt ohne Treffer eine leere Liste' },
          { criterion: '#3-AK1', file: 'test/sprint.test.js', name: 'zeigt nur Stories des gewählten Sprints' },
        ], openDecisions: [] };
      case 'implementierung': {
        const fixing = task.prompt.includes('Behebe diese Review-Findings');
        const sprint = task.prompt.includes('Implementiere Story #3');
        if (!fixing && !sprint) await task.confirmShell('node --check src/filter.js');
        await write('src/filter.js', fixing ? SAFE + BY_SPRINT : sprint ? UNSAFE + BY_SPRINT : UNSAFE);
        return {
          summary: 'Stories lassen sich nach Titel durchsuchen und nach Sprint filtern.',
          stories: [sprint
            ? { story: 3, description: 'Die Liste lässt sich auf einen Sprint eingrenzen, damit die aktuelle Arbeit sichtbar ist.', tasks: ['Filter nach Sprint ergänzen'] }
            : { story: 2, description: 'Stories lassen sich über ihren Titel finden.', tasks: [fixing ? 'Sucheingabe nicht als Muster auswerten' : 'Suche nach Titel ergänzen'] }],
          assumptions: ['Groß- und Kleinschreibung spielt bei der Suche keine Rolle.'],
          deviations: [],
          mostCriticalChange: 'src/filter.js: Die Suche verarbeitet freie Eingaben.',
          blastRadius: 'Nur die Liste der Stories.',
          riskScore: 2,
        };
      }
      case 'refinement':
        return task.prompt.includes('Frage der KI: ')
          ? {
              reply: 'Ich habe #4 vollständig ausformuliert. Das Löschen ist eine eigene Interaktion und steht deshalb in einer neuen Story. Prüfe beide und setze sie dann auf „Ready“.',
              questions: [],
              changes: [
                { number: 4, type: 'User Story', title: '[Story] Suche speichern', body: storyBody('Als entwickelnde Person möchte ich eine Suche unter einem Namen speichern, damit ich sie nicht neu eingeben muss.', 'Scenario: Suche wird gespeichert\n  Given eine Suche nach "run"\n  When ich sie als "Läufe" speichere\n  Then steht "Läufe" in meinen Suchen'), reason: 'Kriterien, Abuse Stories und Threat Model ergänzt.' },
                { number: null, type: 'User Story', title: '[Story] Gespeicherte Suche löschen', body: storyBody('Als entwickelnde Person möchte ich eine gespeicherte Suche löschen, damit die Liste übersichtlich bleibt.', 'Scenario: Suche wird gelöscht\n  Given die gespeicherte Suche "Läufe"\n  When ich sie lösche\n  Then steht "Läufe" nicht mehr in meinen Suchen'), reason: 'Löschen ist eine eigene UI-Interaktion.' },
              ],
            }
          : {
              reply: 'Die Story nennt den Wunsch, aber noch keine prüfbaren Kriterien. Eine fachliche Frage ist offen.',
              questions: [{ question: 'Wie soll eine gespeicherte Suche heißen?', recommendation: 'Die Person vergibt einen eigenen Namen.' }],
              changes: [],
            };
      case 'diskussion':
        return task.prompt.startsWith('Fasse das Ergebnis')
          ? { title: 'Suche im Backlog', markdown: '## Entscheidungen\n\n- Die Suche berücksichtigt nur offene Tickets.\n\n## Betroffene Seiten\n\n- FR-001' }
          : { reply: 'Die Spezifikation verlangt Backlog-, Kanban- und Sprint-Sichten ([[FR-001-backlog-verwalten|FR-001]]), legt den Umfang der Suche aber nicht fest. Ich empfehle, nur offene Tickets zu durchsuchen.', sources: ['FR-001', 'CC-001'] };
      case 'review': {
        const result = { checked: 'Diff, Tests und verknüpfte Stories gelesen.', notChecked: '', findings: [] as unknown[] };
        if (task.role.includes('Security') && task.prompt.includes('new RegExp(')) {
          result.findings.push({ ...finding, severity: 'blocker', title: 'Suchtext wird als regulärer Ausdruck ausgeführt', detail: 'Ein präparierter Suchtext kann die Oberfläche blockieren. Suche ohne regulären Ausdruck umsetzen.', file: 'src/filter.js', line: 1, relatesTo: '#2' });
        }
        if (task.role.includes('Dokumentation')) {
          result.findings.push({ ...finding, title: 'Filter ist nicht dokumentiert', detail: 'Im User Guide fehlt ein Hinweis auf die Suche.', evidence: 'offen', relatesTo: '#2' });
        }
        return result;
      }
    }
  }
}
