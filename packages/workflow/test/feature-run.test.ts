import { describe, expect, test } from 'vitest';
import { FeatureRun, LENSES } from '../src/index.ts';
import type { AgentTask, HumanAnswer, PlanningMode, StackedCommit, TestReport, Ticket, Workspace } from '../src/index.ts';

const story: Ticket = {
  number: 2, title: 'Story', url: '', type: 'User Story', status: 'Ready', open: true, labels: [], assignees: [], parent: 1, sprint: null,
  body: '### Akzeptanzkriterien (Gherkin)\n\nScenario: A\n  When x\n  Then y',
};
const feature: Ticket = { ...story, number: 1, title: '[Feature] Suche', type: 'Feature', body: 'FR-001', parent: null };
const implementation = { summary: 'Fertig @team', stories: [{ story: 2, description: 'Sucht.', tasks: ['Suche bauen'] }], assumptions: [], deviations: [], mostCriticalChange: 'a', blastRadius: 'b', riskScore: 3 };
const finding = (title: string, severity = 'blocker') => ({ severity, title, detail: '', file: null, line: null, relatesTo: '#2', evidence: 'belegt' });

interface Script {
  planning?: PlanningMode;
  stories?: Ticket[];
  agent?: (task: AgentTask, call: number) => unknown;
  /** Status je Testname und Testlauf, geht `tests` vor. */
  reports?: Record<string, 'bestanden' | 'fehlgeschlagen'>[];
  /** Status des einzigen Akzeptanztests je Testlauf. */
  tests?: ('bestanden' | 'fehlgeschlagen')[];
  answer?: (run: FeatureRun) => HumanAnswer | null;
  checkContent?: (run: FeatureRun) => void;
}

/** Spielt einen Run mit Arbeitskopie im Speicher; Agenten schreiben über `files`. */
function play(script: Script = {}) {
  const log: string[] = [];
  const files = new Map<string, number>();
  const stacks: StackedCommit[] = [];
  const tasks: string[] = [];
  const pulls: { title: string; body: string }[] = [];
  const counts = new Map<string, number>();
  const tests = [...(script.tests ?? ['fehlgeschlagen', 'bestanden'])];
  let clock = 0;
  const workspace: Workspace = {
    path: '/w', branch: 'feature/1', testCommand: 'npm test',
    prepare: async () => {},
    head: async () => `c${clock}`,
    changedFiles: async (since) => [...files].filter(([, at]) => at > Number(since.slice(1))).map(([name]) => name),
    diff: async () => 'DIFF',
    commit: async (message) => { clock += 1; log.push(message); return `c${clock}`; },
    restack: async (_base, commits) => { stacks.push(...commits); log.push('restack'); },
    runTests: async (): Promise<TestReport> => {
      if (script.reports) {
        const cases = Object.entries(script.reports.length > 1 ? script.reports.shift()! : script.reports[0]!).map(([name, status]) => ({ name, status }));
        return { exitCode: cases.every(({ status }) => status === 'bestanden') ? 0 : 1, cases, output: '' };
      }
      const status = tests.length > 1 ? tests.shift()! : tests[0]!;
      return { exitCode: status === 'bestanden' ? 0 : 1, cases: [{ name: 'a', status }], output: '' };
    },
    isTestFile: (path) => path.startsWith('test/'),
    push: async () => { log.push('push'); },
  };
  const write = (file: string) => files.set(file, clock + 0.5);
  const run: FeatureRun = new FeatureRun({
    feature, stories: script.stories ?? [story], startedBy: 'petra', baseCommit: 'c0', planning: script.planning ?? 'mit-review', language: 'de', workspace,
    runtime: {
      name: 'Test',
      unavailable: async () => undefined,
      run: async (task) => {
        const call = (counts.get(task.role) ?? 0) + 1;
        counts.set(task.role, call);
        log.push(task.role);
        const scripted = await script.agent?.(task, call);
        if (scripted !== undefined) return scripted;
        if (task.phase === 'planung') return { plan: 'P', openDecisions: [] };
        if (task.phase === 'planreview') return { findings: [] };
        if (task.phase === 'tests') { write('test/a.js'); return { tests: [{ criterion: '#2-AK1', file: 'test/a.js', name: 'a' }], openDecisions: [] }; }
        if (task.phase === 'implementierung') { write('src/a.js'); return implementation; }
        return { checked: 'alles', notChecked: '', findings: [] };
      },
    },
    pullRequests: { create: async (input) => { pulls.push(input); return { number: 9, url: 'u' }; } },
    createTask: async (parent, title) => { tasks.push(`#${parent} ${title}`); return 100 + tasks.length; },
    checkContent: async () => script.checkContent?.(run),
    onChange: (state) => {
      const request = state.waiting[0];
      if (!request) return;
      queueMicrotask(() => {
        if (!run.state.waiting.some((entry) => entry.id === request.id)) return;
        const answer = request.kind === 'shell' && !script.answer ? { kind: 'shell' as const, allow: true } : script.answer?.(run) ?? (request.kind === 'shell' ? { kind: 'shell' as const, allow: true } : null);
        if (answer) run.answer(request.id, answer, 'petra');
      });
    },
  });
  return { run, log, pulls, stacks, tasks, write, finished: run.start() };
}

describe('Feature-Lauf', () => {
  test('führt alle Phasen in der vorgeschriebenen Reihenfolge bis zum PR', async () => {
    const { run, log, pulls, stacks, finished } = play();
    await finished;
    expect(run.state.outcome).toBe('pr-offen');
    const reviews = log.filter((entry) => entry.startsWith('Review:'));
    expect(reviews).toHaveLength(12);
    expect(reviews.at(-1)).toContain('Security');
    expect(log.filter((entry) => !entry.startsWith('Review:'))).toEqual([
      'Planungsagent', 'Planreview-Agent', 'Implementierungsagent: Tests', 'wip: acceptance tests',
      'Implementierungsagent', 'wip: story #2', 'restack', 'push',
    ]);
    expect(stacks).toEqual([{
      message: 'feat(#2): Story\n\nSucht.\n\ntask(#101): Suche bauen',
      files: [{ path: 'src/a.js', from: 'c2' }, { path: 'test/a.js', from: 'c2' }],
    }]);
    expect(pulls[0]!.title).toBe('feat(#1): Suche');
    for (const part of ['#2-AK1', 'Most critical change', 'Blast Radius', 'Risk Score', 'FR-001', 'petra', ...LENSES.map((lens) => lens.title)]) expect(pulls[0]!.body).toContain(part);
    expect(pulls[0]!.body).not.toMatch(/closes|@team/i);
  });

  test('setzt die Stories nacheinander um und gibt jeder einen eigenen Commit', async () => {
    const second: Ticket = { ...story, number: 3, title: '[Story] Filter' };
    const entry = (number: number, task: string) => ({ ...implementation, stories: [{ story: number, description: `D${number}`, tasks: [task] }] });
    const prompts: string[] = [];
    const game = play({
      stories: [story, second],
      agent: (task, call) => {
        if (task.phase === 'tests') {
          game.write('test/a.js');
          game.write('test/b.js');
          return { tests: [{ criterion: '#2-AK1', file: 'test/a.js', name: 'a' }, { criterion: '#3-AK1', file: 'test/b.js', name: 'b' }] };
        }
        if (task.phase === 'implementierung') {
          prompts.push(task.prompt);
          if (call === 3) { game.write('src/a.js'); game.write('src/neu.js'); return entry(2, 'Lücke schließen'); }
          game.write('src/gemeinsam.js');
          game.write(call === 1 ? 'src/a.js' : 'src/b.js');
          return call === 1 ? entry(2, 'Suche bauen') : entry(3, 'Filter bauen');
        }
        return task.role.includes('Security') && call === 1 ? { checked: 'x', notChecked: '', findings: [finding('Lücke')] } : undefined;
      },
      reports: [{ a: 'fehlgeschlagen', b: 'fehlgeschlagen' }, { a: 'bestanden', b: 'fehlgeschlagen' }, { a: 'bestanden', b: 'bestanden' }],
    });
    await game.finished;
    expect(game.run.state.reason).toBeNull();
    expect(prompts.map((prompt) => /^(?:Implementiere Story #\d|Behebe)/.exec(prompt)?.[0])).toEqual(['Implementiere Story #2', 'Implementiere Story #3', 'Behebe']);
    expect(game.stacks.map(({ message }) => message)).toEqual([
      'feat(#2): Story\n\nD2\n\ntask(#101): Suche bauen\ntask(#102): Lücke schließen',
      'feat(#3): Filter\n\nD3\n\ntask(#103): Filter bauen',
    ]);
    expect(game.stacks.map(({ files }) => files.map(({ path, from }) => `${path} ${from}`))).toEqual([
      ['src/a.js c4', 'src/gemeinsam.js c2', 'test/a.js c4'],
      ['src/b.js c4', 'src/gemeinsam.js c4', 'src/neu.js c4', 'test/b.js c4'],
    ]);
  });

  test('startet Security erst, wenn die elf anderen Reviews fertig sind', async () => {
    let running = 0;
    let most = 0;
    let whenSecurity = -1;
    const { finished } = play({ agent: async (task) => {
      if (task.phase !== 'review') return undefined;
      if (task.role.includes('Security')) whenSecurity = running;
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return undefined;
    } });
    await finished;
    expect([most, whenSecurity]).toEqual([11, 0]);
  });

  test('überarbeitet den Plan nach Findings und übergibt bei Stillstand', async () => {
    const fixed = play({ agent: (task, call) => (task.phase === 'planreview' && call === 1 ? { findings: [finding('Lücke')] } : undefined) });
    await fixed.finished;
    expect(fixed.run.state.outcome).toBe('pr-offen');
    const stuck = play({ agent: (task) => (task.phase === 'planreview' ? { findings: [finding('Lücke')] } : undefined) });
    await stuck.finished;
    expect(stuck.run.state).toMatchObject({ outcome: 'übergeben', phase: 'planreview' });
  });

  test('fragt bei offenen fachlichen Entscheidungen die Person und plant neu', async () => {
    let prompt = '';
    const { run, finished } = play({
      agent: (task, call) => {
        if (task.phase !== 'planung') return undefined;
        prompt = task.prompt;
        return { plan: 'P', openDecisions: call === 1 ? ['Rot oder blau?'] : [] };
      },
      answer: (current) => (current.state.waiting[0]?.kind === 'entscheidung' ? { kind: 'entscheidung', text: 'Blau' } : null),
    });
    await finished;
    expect(run.state.outcome).toBe('pr-offen');
    expect(prompt).toContain('Rot oder blau? → Blau');
  });

  test.each([
    ['ohne-review', ['Planungsagent'], 'mit Plan, Planreview übersprungen'],
    ['ohne', [], 'Plan und Planreview übersprungen'],
  ] as const)('überspringt Planungsphasen bei „%s“, aber weder Gates noch Reviews', async (planning, planners, note) => {
    const prompts: string[] = [];
    const { run, log, pulls, finished } = play({ planning, agent: (task) => { if (task.phase === 'tests' || task.phase === 'implementierung') prompts.push(task.prompt); return undefined; } });
    expect(run.state.phase).toBe(planning === 'ohne' ? 'tests' : 'planung');
    await finished;
    expect(run.state.outcome).toBe('pr-offen');
    expect(log.filter((entry) => !entry.startsWith('Review:'))).toEqual([
      ...planners, 'Implementierungsagent: Tests', 'wip: acceptance tests', 'Implementierungsagent', 'wip: story #2', 'restack', 'push',
    ]);
    expect(log.filter((entry) => entry.startsWith('Review:'))).toHaveLength(12);
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) expect([prompt.includes('<plan>'), prompt.includes('keinen Plan')]).toEqual([planning !== 'ohne', planning === 'ohne']);
    expect(pulls[0]!.body).toContain(note);
  });

  test('stellt fachliche Fragen ohne Plan vor den Tests und gibt die Antworten an alle weiteren Agenten', async () => {
    const later: string[] = [];
    const { run, log, finished } = play({
      planning: 'ohne',
      agent: (task, call) => {
        if (task.phase === 'tests' && call === 1) return { tests: [], openDecisions: ['Rot oder blau?'] };
        later.push(task.prompt);
        return undefined;
      },
      answer: (current) => (current.state.waiting[0]?.kind === 'entscheidung' ? { kind: 'entscheidung', text: 'Blau' } : null),
    });
    await finished;
    expect(run.state.outcome).toBe('pr-offen');
    expect(log.filter((entry) => entry === 'Implementierungsagent: Tests')).toHaveLength(2);
    expect(later).toHaveLength(14);
    for (const prompt of later) expect(prompt).toContain('Rot oder blau? → Blau');
  });

  test('stoppt Produktcode vor dem Test first Gate, ohne ihn auszuführen', async () => {
    let asked = false;
    const game = play({
      agent: (task) => { if (task.phase === 'tests') game.write('src/a.js'); return undefined; },
      answer: () => { asked = true; return null; },
    });
    await game.finished;
    expect(game.run.state).toMatchObject({ outcome: 'übergeben', phase: 'tests' });
    expect(asked).toBe(false);
  });

  test('übergibt, wenn Tests ohne Fortschritt fehlschlagen', async () => {
    const { run, log, finished } = play({ tests: ['fehlgeschlagen'] });
    await finished;
    expect(run.state).toMatchObject({ outcome: 'übergeben', phase: 'implementierung' });
    expect(log).not.toContain('push');
  });

  test('startet nach einer Korrektur eine vollständige neue Runde', async () => {
    const { run, log, finished } = play({ agent: (task, call) => (task.role.includes('Security') && call === 1 ? { checked: 'x', notChecked: '', findings: [finding('Lücke')] } : undefined) });
    await finished;
    expect(run.state.outcome).toBe('pr-offen');
    expect(run.state.rounds.map((round) => round.lenses.length)).toEqual([12, 12]);
    expect(log).toContain('wip: review findings');
  });

  test('öffnet bei unverändertem Security-Blocker keinen PR', async () => {
    const { run, pulls, log, tasks, finished } = play({ agent: (task) => (task.role.includes('Security') ? { checked: 'x', notChecked: '', findings: [finding('Lücke')] } : undefined) });
    await finished;
    expect(run.state.outcome).toBe('übergeben');
    expect(run.state.rounds).toHaveLength(2);
    expect([pulls.length, log.includes('push'), tasks]).toEqual([0, false, []]);
  });

  test('wartet bei Hinweisen auf eine begründete Akzeptanz und nennt sie im PR', async () => {
    const { run, pulls, finished } = play({
      agent: (task) => (task.role.includes('Design') ? { checked: 'x', notChecked: '', findings: [finding('Langer Name', 'hinweis')] } : undefined),
      answer: (current) => {
        const request = current.state.waiting[0]!;
        if (request.kind !== 'findings') return null;
        expect(() => current.answer(request.id, { kind: 'findings', decision: 'akzeptieren', reason: ' ' }, 'petra')).toThrow('Begründung');
        return { kind: 'findings', decision: 'akzeptieren', reason: 'Kommt später' };
      },
    });
    await finished;
    expect(run.state.outcome).toBe('pr-offen');
    expect(pulls[0]!.body).toContain('Langer Name (belegt). Akzeptiert von petra: Kommt später');
  });

  test.each([
    ['bei einem Agentenfehler', { agent: (task: AgentTask) => { if (task.role.includes('Dokumentation')) throw new Error('Werkzeug fehlt'); return undefined; } }, 'Werkzeug fehlt'],
    ['bei ungültiger Ausgabe', { agent: (task: AgentTask) => (task.phase === 'planung' ? { plan: 3 } : undefined) }, 'kein gültiges Ergebnis'],
    ['bei abgelehntem Testbefehl', { answer: () => ({ kind: 'shell' as const, allow: false }) }, 'nicht erlaubt'],
  ])('übergibt %s', async (_name, script, reason) => {
    const { run, finished } = play(script);
    await finished;
    expect(run.state.outcome).toBe('übergeben');
    expect(run.state.reason).toContain(reason);
  });

  test('übergibt, wenn ein lesender Agent den Worktree ändert', async () => {
    const game = play({ agent: (task) => { if (task.role.includes('Daten')) game.write('src/b.js'); return undefined; } });
    await game.finished;
    expect(game.run.state.reason).toContain('lesender Agent');
  });

  test('beendet den Run bei Invalidierung und öffnet keinen PR', async () => {
    const { run, pulls, finished } = play({ checkContent: (current) => current.invalidate('Story geändert') });
    await finished;
    expect(run.state).toMatchObject({ outcome: 'ungültig', reason: 'Story geändert' });
    expect(pulls).toEqual([]);
  });

  test('bricht auch ab, während eine Rückfrage offen ist', async () => {
    const { run, finished } = play({ answer: (current) => { current.cancel('petra'); return null; } });
    await finished;
    expect(run.state).toMatchObject({ outcome: 'abgebrochen', waiting: [] });
  });
});
