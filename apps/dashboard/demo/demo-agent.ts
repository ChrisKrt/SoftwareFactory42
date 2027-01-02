import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { keepSecurity, withSecurity } from '@factory/workflow';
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

const quality = (limit: string, extra = '') => `---
id: QR-001
type: quality-requirement
title: Schnelle Suche
status: draft
---

# Schnelle Suche

**Scenario (Q42 quality scenario).** Treffer erscheinen sofort

- **Source.** entwickelnde Person
- **Stimulus.** sucht nach einem Text
- **Environment.** Backlog mit 1000 Stories
- **Response.** die passenden Stories erscheinen
- **Measure.** ${limit}
${extra}`;

/** Die Seite der Spezifikation, die der Lauf anpasst: ein geändertes und ein neues Qualitätsszenario. */
export const DEMO_SPEC = {
  path: 'sys42/spec/wiki/quality-requirements/QR-001-schnelle-suche.md',
  before: quality('nach höchstens zwei Sekunden'),
  after: quality('nach höchstens einer Sekunde', `
**Scenario (Q42 quality scenario).** Eingaben können die Suche nicht lahmlegen

- **Source.** beliebige Person
- **Stimulus.** sucht nach Sonderzeichen wie (a+)+$
- **Environment.** Backlog mit 1000 Stories
- **Response.** der Text wird wörtlich gesucht
- **Measure.** nach höchstens einer Sekunde
`),
};

/** Anforderung, auf die Tickets und Chat der Demo verweisen. Feature-Seiten haben keine Akzeptanzkriterien. */
export const DEMO_REQUIREMENT = {
  path: 'sys42/spec/wiki/functional-requirements/FR-001-backlog-verwalten.md',
  text: `---
id: FR-001
type: functional-requirement
title: Backlog verwalten
status: draft
level: feature
---

# Backlog verwalten

## Requirement

Das Dashboard zeigt alle Stories des Backlogs. Nutzende durchsuchen sie nach Text und filtern sie nach Sprint.
`,
};

const CHOICE = {
  version: '1.0',
  createSurface: {
    surfaceId: 'umfang',
    components: [
      { id: 'root', component: 'Column', children: ['wahl', 'grund', 'senden'] },
      { id: 'wahl', component: 'ChoicePicker', label: 'Was soll die Suche durchsuchen?', variant: 'mutuallyExclusive', options: [{ label: 'Nur offene Tickets', value: 'Nur offene Tickets' }, { label: 'Alle Tickets, auch erledigte', value: 'Alle Tickets' }], value: { '@path': '/wahl' } },
      { id: 'grund', component: 'TextField', label: 'Begründung', value: { '@path': '/grund' }, variant: 'longText' },
      { id: 'senden', component: 'Button', variant: 'primary', child: 'text', action: { event: { name: 'entscheiden', userMessage: 'Meine Entscheidung zum Umfang der Suche', context: { Umfang: { '@path': '/wahl' }, Begründung: { '@path': '/grund' } } } } },
      { id: 'text', component: 'Text', text: 'Entscheidung senden' },
    ],
    dataModel: { wahl: ['Nur offene Tickets'], grund: '' },
  },
};

const DISCUSSION = `Die Spezifikation verlangt Backlog-, Kanban- und Sprint-Sichten ([[FR-001-backlog-verwalten|FR-001]]), legt den Umfang der Suche aber **nicht fest**. Der Ticketstatus aus [[CC-001]] gibt zwei Möglichkeiten vor:

| Umfang | Vorteil | Nachteil |
| --- | --- | --- |
| Nur offene Tickets | kurze Trefferliste | Erledigtes bleibt unsichtbar |
| Alle Tickets | auch Vergangenes auffindbar | viele alte Treffer |

\`\`\`mermaid
flowchart LR
  S[Suchtext] --> F{Ticket offen?}
  F -- ja --> T[Treffer]
  F -- nein --> A[ausgeblendet]
\`\`\`

> [!tip] Empfehlung
> Durchsuche nur offene Tickets. Erledigte findest du in GitHub.`;

const EMPTY = { questions: [], changes: [], sortings: [], drafts: [] };

const SECURITY = {
  abuse1: 'Als Angreifer möchte ich Skripte im Namen einer Suche speichern, damit sie bei anderen ausgeführt werden.',
  abuse2: 'Als Angreifer möchte ich unbegrenzt viele Suchen speichern, damit das Dashboard nicht mehr startet.',
  actors: 'angemeldete Person, Personen mit Schreibrecht im Repository',
  assets: 'gespeicherte Suchen, Verfügbarkeit der Oberfläche',
  boundaries: 'Namen und Suchtexte sind nicht vertrauenswürdig',
  threats: 'Skripte im Namen: Namen nur als Text ausgeben. Zu viele Suchen: Anzahl und Länge begrenzen. Fremde Suchen lesen: je Person trennen.',
};

/** Einordnung nach Stichworten im Titel. */
function sort(title: string) {
  if (/suchen|durchsuchen/i.test(title)) return { category: 'Duplikat', duplicateOf: 2, reason: 'Dieselbe Suche beschreibt schon #2.' };
  if (/friert|stürzt|fehler/i.test(title)) return { category: 'Bug', violates: '#2', reason: 'Die Suche liefert nicht, was #2 verlangt.' };
  if (title.endsWith('?')) return { category: 'Offene Frage', reason: 'Die Spezifikation legt das nicht fest.' };
  return { category: 'Chore', reason: 'Technische Arbeit ohne neues Verhalten.' };
}

/**
 * Drehbuch statt KI. Dateien, Commits und Testläufe sind echt, nur die Antworten stehen fest.
 * Der Ablauf zeigt je einen Umlauf im Planreview und in der Review-Schleife.
 */
export class DemoAgent implements AgentRuntime {
  readonly name: string;
  readonly #delay: number;

  constructor(delay: number, model: string) {
    this.name = `Demo-Drehbuch ohne KI mit ${model}`;
    this.#delay = delay;
  }

  async unavailable() {
    return undefined;
  }

  /** Liest scheinbar Dateien und schreibt den Text stückweise, wie es eine echte KI tut. */
  async #speak(task: AgentTask, files: string[], text: string): Promise<void> {
    const pause = (share: number) => wait(this.#delay * share, undefined, { signal: task.signal });
    for (const [index, path] of files.entries()) {
      task.onEvent?.({ type: 'tool', id: `w${index}`, name: 'view', input: { path } });
      await pause(0.4);
      task.onEvent?.({ type: 'tool-end', id: `w${index}`, ok: true });
    }
    task.onEvent?.({ type: 'message' });
    for (const delta of text.match(/[\s\S]{1,12}/g) ?? []) {
      task.onEvent?.({ type: 'text', delta });
      if (this.#delay) await pause(0.02);
    }
  }

  async run(task: AgentTask): Promise<unknown> {
    const result = await this.#act(task);
    if (task.phase === 'refinement') await this.#speak(task, ['sys42/spec/wiki/functional-requirements/FR-001-backlog-verwalten.md'], JSON.stringify(result));
    if (task.phase === 'diskussion') await this.#speak(task, ['sys42/spec/index.md', 'sys42/spec/wiki/functional-requirements/FR-001-backlog-verwalten.md', 'sys42/spec/wiki/crosscutting-concepts/CC-001-ticketlebenszyklus.md'], JSON.stringify(result));
    return result;
  }

  #refine(task: AgentTask) {
    if (task.role === 'Security-Experte') {
      const [, number, title, body] = /<ticket>\n#(\d+) \([^\n]*?\) (.*)\n\n([\s\S]*?)<\/ticket>/.exec(task.prompt) ?? [];
      return { ...EMPTY, reply: 'Im Threat Model fehlte, wer gespeicherte Suchen lesen darf. Das habe ich ergänzt.', changes: [{ number: Number(number), type: 'User Story', title, body: withSecurity(body!, SECURITY), reason: 'Zugriff auf fremde Suchen ergänzt.', security: true }] };
    }
    if (!task.prompt.includes('Frage der KI: ')) {
      return { ...EMPTY, reply: 'Die Story nennt den Wunsch, aber noch keine prüfbaren Kriterien. Eine fachliche Frage ist offen.', questions: [{ question: 'Wie soll eine gespeicherte Suche heißen?', recommendation: 'Die Person vergibt einen eigenen Namen.' }] };
    }
    const story = (text: string, criteria: string) => keepSecurity(storyBody(text, criteria), '');
    return {
      ...EMPTY,
      reply: 'Ich habe #4 vollständig ausformuliert. Das Löschen ist eine eigene Interaktion und steht deshalb in einer neuen Story. Prüfe beide Vorschläge.',
      changes: [
        { number: 4, type: 'User Story', title: '[Story] Suche speichern', body: story('Als entwickelnde Person möchte ich eine Suche unter einem Namen speichern, damit ich sie nicht neu eingeben muss.', 'Scenario: Suche wird gespeichert\n  Given eine Suche nach "run"\n  When ich sie als "Läufe" speichere\n  Then steht "Läufe" in meinen Suchen'), reason: 'Kriterien ergänzt.', security: false },
        { number: null, type: 'User Story', title: '[Story] Gespeicherte Suche löschen', body: story('Als entwickelnde Person möchte ich eine gespeicherte Suche löschen, damit die Liste übersichtlich bleibt.', 'Scenario: Suche wird gelöscht\n  Given die gespeicherte Suche "Läufe"\n  When ich sie lösche\n  Then steht "Läufe" nicht mehr in meinen Suchen'), reason: 'Löschen ist eine eigene UI-Interaktion.', security: false },
      ],
    };
  }

  #chat(task: AgentTask) {
    const last = task.prompt.slice(task.prompt.lastIndexOf('Person: '));
    if (/sortiere|ordne/i.test(last)) {
      const sortings = [...task.prompt.matchAll(/<inbox>\n#(\d+) \([^\n]*?\) (.*)/g)].map(([, number, title]) => ({ number: Number(number), duplicateOf: null, parent: null, violates: null, ...sort(title!) }));
      return { ...EMPTY, reply: `Ich habe ${sortings.length} ${sortings.length === 1 ? 'Ticket' : 'Tickets'} eingeordnet. Entscheiden kannst nur du.`, sortings };
    }
    if (/\bein(en)? ticket/i.test(last)) {
      return { ...EMPTY, reply: 'So würde ich es festhalten. Passe den Entwurf an, wenn etwas fehlt.', drafts: [{ title: 'Suche im Backlog', body: '## Entscheidungen\n\n- Die Suche berücksichtigt nur offene Tickets.\n\n## Betroffene Seiten\n\n- FR-001' }] };
    }
    if (last.includes('Meine Entscheidung')) return { ...EMPTY, reply: 'Verstanden, das halte ich so fest. Betroffen ist [[FR-001]]: Dort fehlt ein Satz zum Umfang der Suche. Soll ich daraus ein Ticket entwerfen?' };
    return { ...EMPTY, reply: `${DISCUSSION}\n\n\`\`\`a2ui\n${JSON.stringify(CHOICE)}\n\`\`\`` };
  }

  async #act(task: AgentTask): Promise<unknown> {
    await wait(this.#delay * (0.5 + Math.random()), undefined, { signal: task.signal });
    const write = async (file: string, content: string) => {
      await mkdir(dirname(join(task.worktree, file)), { recursive: true });
      await writeFile(join(task.worktree, file), content);
    };
    const finding = { severity: 'hinweis', detail: '', file: null, line: null, relatesTo: '#1', evidence: 'belegt' };
    // Ein Bug-Lauf misst an der Suche, die er verletzt, und liefert genau einen Eintrag für den Bug.
    const bug = Number(/^Bug #(\d+), Basis/m.exec(task.prompt)?.[1] ?? 0);
    const chore = Number(/^Chore #(\d+), Basis/m.exec(task.prompt)?.[1] ?? 0);

    switch (task.phase) {
      case 'planung':
        return { plan: `1. Tests für Suche und Sprintfilter\n2. Modul src/filter.js${task.prompt.includes('Leere Trefferliste') ? '\n3. Leere Trefferliste abdecken' : ''}`, openDecisions: [] };
      case 'planreview':
        return { findings: task.prompt.includes('3. Leere Trefferliste') ? [] : [{ ...finding, severity: 'blocker', title: 'Leere Trefferliste fehlt im Plan', detail: 'Ein Kriterium verlangt den Fall ohne Treffer.' }] };
      case 'tests': {
        const search = [
          { criterion: '#2-AK1', file: 'test/search.test.js', name: 'zeigt nur Stories mit dem Suchwort' },
          { criterion: '#2-AK2', file: 'test/search.test.js', name: 'zeigt ohne Treffer eine leere Liste' },
        ];
        await write('test/search.test.js', SEARCH_TESTS);
        if (bug) return { tests: search, openDecisions: [] };
        await write('test/sprint.test.js', SPRINT_TESTS);
        await write(DEMO_SPEC.path, DEMO_SPEC.after);
        return { tests: [...search, { criterion: '#3-AK1', file: 'test/sprint.test.js', name: 'zeigt nur Stories des gewählten Sprints' }], openDecisions: [] };
      }
      case 'implementierung': {
        if (chore) {
          await write('.editorconfig', 'root = true\n\n[*]\nend_of_line = lf\n');
          return {
            summary: 'Editoren speichern Dateien mit einheitlichen Zeilenenden.',
            stories: [{ story: chore, description: 'Eine .editorconfig legt die Zeilenenden fest.', tasks: ['.editorconfig anlegen'] }],
            assumptions: [], deviations: [], startSteps: ['`node --test` ausführen'], screenshots: [], noScreenshotsReason: 'Ein Chore ändert nichts Sichtbares.',
            technicalChecks: [], specChanges: [], openSpecGaps: [], mostCriticalChange: '.editorconfig: gilt für alle Dateien.', blastRadius: 'Nur das Speichern in Editoren.', riskScore: 1,
          };
        }
        const fixing = task.prompt.includes('Behebe diese Review-Findings');
        const sprint = task.prompt.includes('Implementiere Story #3');
        if (!fixing && !sprint) await task.confirmShell('node --check src/filter.js');
        await write('src/filter.js', bug ? SAFE : fixing ? SAFE + BY_SPRINT : sprint ? UNSAFE + BY_SPRINT : UNSAFE);
        return {
          summary: 'Stories lassen sich nach Titel durchsuchen und nach Sprint filtern.',
          stories: [bug
            ? { story: bug, description: 'Die Suche vergleicht den Text wörtlich.', tasks: ['Suche wörtlich vergleichen'] }
            : sprint
            ? { story: 3, description: 'Die Liste lässt sich auf einen Sprint eingrenzen, damit die aktuelle Arbeit sichtbar ist.', tasks: ['Filter nach Sprint ergänzen'] }
            : { story: 2, description: 'Stories lassen sich über ihren Titel finden.', tasks: [fixing ? 'Sucheingabe nicht als Muster auswerten' : 'Suche nach Titel ergänzen'] }],
          assumptions: ['Groß- und Kleinschreibung spielt bei der Suche keine Rolle.'],
          deviations: [],
          startSteps: ['`node --test` ausführen', '`src/filter.js` in der Node-Konsole laden und `search` aufrufen'],
          screenshots: [],
          noScreenshotsReason: 'Die Änderung betrifft nur ein Modul ohne Oberfläche.',
          technicalChecks: ['Verhalten bei mehreren tausend Stories messen.'],
          specChanges: [{ page: 'QR-001', reason: 'Die Person will Treffer nach einer Sekunde, und der Schutz vor teuren Eingaben fehlte.' }],
          openSpecGaps: ['Ob die Suche auch Beschreibungen umfasst, ist nicht festgelegt.'],
          mostCriticalChange: 'src/filter.js: Die Suche verarbeitet freie Eingaben.',
          blastRadius: 'Nur die Liste der Stories.',
          riskScore: 2,
        };
      }
      case 'refinement':
        return 'abuse1' in (task.outputSchema?.properties as object) ? SECURITY : this.#refine(task);
      case 'diskussion':
        return this.#chat(task);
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
