import { describe, expect, test } from 'vitest';
import { LENSES, allowedStatuses, applyTests, criteriaOf, inInbox, isContentLocked, missingFor, noProgress, permissionsFor, pullRequestGate, readiness, specReferences, testFirstGate, testsGreenGate } from '../src/index.ts';
import type { Criterion, Finding, ReviewRound, TestReport, Ticket } from '../src/index.ts';

const body = (criteria: string) => ['Persona / Rolle', 'User Story', 'Abuse Story 1', 'Abuse Story 2', 'Threat Model']
  .map((heading) => `### ${heading}\n\nText zu FR-001`).concat(`### Akzeptanzkriterien (Gherkin)\n\n${criteria}`).join('\n\n');
const complete = body('Scenario: A\n  When x\n  Then y');
const ticket = (changes: Partial<Ticket> = {}): Ticket => ({
  number: 7, title: 'T', body: complete, url: '', type: 'User Story', status: 'Ready', open: true, labels: [], assignees: [], parent: 1, sprint: null, ...changes,
});
const violable = { stories: new Set([2]), qualities: new Set(['QR-001']) };
const roles = { productOwners: ['Petra'], architectureLeads: ['Arne'] };

describe('Story', () => {
  test('liest jedes Szenario als Kriterium, auch in Codeblöcken und auf Deutsch', () => {
    const criteria = criteriaOf({ number: 7, body: body('```gherkin\nScenario: A\n  When x\n  Then y\n\nSzenario: B\n  Wenn x\n  Dann y\n```') });
    expect(criteria.map(({ id, title }) => [id, title])).toEqual([['#7-AK1', 'A'], ['#7-AK2', 'B']]);
  });

  test('ist erst mit allen Abschnitten und testbaren Kriterien startbereit', () => {
    expect(readiness(ticket())).toEqual([]);
    expect(readiness(ticket({ body: complete.replace('### Abuse Story 2', '### Anderes') }))).toEqual(['Abschnitt „Abuse Story 2“ fehlt']);
    expect(readiness(ticket({ body: body('Scenario: A\n  Given x') }))).toEqual(['#7-AK1 braucht When und Then']);
    expect(readiness(ticket({ body: body('_No response_') }))).toEqual(['Kein Akzeptanzkriterium als Gherkin-Szenario']);
  });

  test.each([
    ['zwei When', 'Scenario: A\n  When x\n  When y\n  Then z', 2],
    ['And nach When', 'Scenario: A\n  When x\n  And y\n  But z\n  Then z', 3],
    ['Stern nach When', 'Scenario: A\n  When x\n  * y\n  Then z', 2],
    ['When nach Then', 'Scenario: A\n  When x\n  Then y\n  When z\n  Then z', 2],
    ['auf Deutsch', 'Szenario: A\n  Wenn x\n  Und y\n  Dann z', 2],
  ])('ist mit mehreren Aktionen je Szenario nicht startbereit: %s', (_name, criteria, count) => {
    const story = ticket({ status: 'Backlog', body: body(`Scenario: Gut\n  When x\n  Then y\n\n${criteria}`) });
    expect(readiness(story)).toEqual([`#7-AK2 hat ${count} When, erlaubt ist genau eines (And und But danach zählen mit)`]);
    expect(allowedStatuses(story, violable)).toEqual([]);
  });

  test('prüft auch Sicherheitskriterien auf mehrere Aktionen', () => {
    const security = `${complete}\n\n### Sicherheitsakzeptanzkriterien (optional)\n\nScenario: B\n  When x\n  And y\n  Then z`;
    expect(readiness(ticket({ body: security })).join()).toContain('#7-AK2 hat 2 When');
  });

  test.each([
    ['Given und Then', 'Scenario: A\n  Given a\n  And b\n  When x\n  Then y\n  And z\n  But w'],
    ['deutschem Gegeben und Dann', 'Szenario: A\n  Angenommen a\n  Und b\n  Wenn x\n  Dann y\n  Und z\n  Aber w'],
    ['einer Tabelle am When', 'Scenario: A\n  When x\n    | a | b |\n  Then y\n  And z'],
  ])('erlaubt And bei %s', (_name, criteria) => {
    expect(readiness(ticket({ body: body(criteria) }))).toEqual([]);
  });

  test('findet verknüpfte IDs der Spezifikation', () => {
    expect(specReferences('FR-001, QR-002 und FR-001, nicht REQ-9')).toEqual(['FR-001', 'QR-002']);
  });
});

describe('Bug', () => {
  const bug = (violated: string) => ticket({ type: 'Bug', status: 'Backlog', body: `### Beobachtetes Verhalten\n\nSiehe #2 und QR-001\n\n### Verletzt: User Story oder Qualitätsanforderung\n\n${violated}` });

  test.each(['- #2', 'https://github.com/o/r/issues/2', '- QR-001', '#2 und QR-001'])('ist mit Verweis „%s“ startbereit', (violated) => {
    expect(missingFor(bug(violated), violable)).toEqual([]);
    expect(allowedStatuses(bug(violated), violable)).toEqual(['Ready']);
  });

  test.each([
    ['', 'weder eine User Story'],
    ['_No response_', 'weder eine User Story'],
    ['FR-001', 'weder eine User Story'],
    ['#1', '#1 ist keine User Story'],
    ['#2 und QR-009', 'QR-009 gibt es in der Spezifikation nicht'],
  ])('ist mit Verweis „%s“ nicht startbereit', (violated, problem) => {
    expect(missingFor(bug(violated), violable).join()).toContain(problem);
    expect(allowedStatuses(bug(violated), violable)).toEqual([]);
  });

  test('kommt aus Doing auch ohne Verweis zurück auf Ready', () => {
    expect(allowedStatuses({ ...bug(''), status: 'Doing' }, violable)).toEqual(['Ready', 'In Review']);
  });
});

describe('Ticketlebenszyklus', () => {
  test('sperrt Inhalte ab Doing und auch nach dem Zurücksetzen auf Ready', () => {
    expect(isContentLocked(ticket())).toBe(false);
    expect(isContentLocked(ticket({ status: 'Doing' }))).toBe(true);
    expect(isContentLocked(ticket({ labels: ['inhalt-gesperrt'] }))).toBe(true);
  });

  test('lässt gesperrte Inhalte nur Product Owner und Architecture Lead ändern', () => {
    const locked = ticket({ status: 'Doing' });
    expect(permissionsFor(locked, 'petra', roles, violable).editContent).toBe(true);
    expect(permissionsFor(locked, 'Arne', roles, violable).editContent).toBe(true);
    expect(permissionsFor(locked, 'Erik', roles, violable).editContent).toBe(false);
  });

  test('erlaubt Doing für Features und Stories nur über den Feature-Start', () => {
    expect(allowedStatuses(ticket(), violable)).toEqual(['Backlog']);
    expect(allowedStatuses(ticket({ type: 'Bug' }), violable)).toEqual(['Backlog', 'Doing']);
    expect(allowedStatuses(ticket({ status: 'Backlog', body: '' }), violable)).toEqual([]);
  });

  test('hält offene Tickets ohne Status in der Inbox, bis die Person entscheidet', () => {
    expect(inInbox(ticket({ status: null }))).toBe(true);
    expect(inInbox(ticket({ status: null, open: false }))).toBe(false);
    expect(inInbox(ticket({ status: 'Backlog' }))).toBe(false);
    expect(permissionsFor(ticket({ status: null }), 'Erik', roles, violable)).toEqual({ editContent: true, markObsolete: false, statuses: [] });
  });
});

const criterion: Criterion = { id: '#7-AK1', story: 7, title: 'A', gherkin: '' };
const mapping = [{ criterion: '#7-AK1', file: 'test/a.test.js', name: 'a' }];
const report = (status: TestReport['cases'][number]['status'], exitCode = status === 'bestanden' ? 0 : 1): TestReport => ({ exitCode, cases: [{ name: 'a', status }], output: '' });
const isTest = (path: string) => path.startsWith('test/');

describe('Test first Gate', () => {
  test('lässt fachlich fehlschlagende, aber laufende Tests durch', () => {
    expect(testFirstGate(applyTests([criterion], mapping, report('fehlgeschlagen')), ['test/a.test.js'], isTest)).toEqual([]);
  });

  test.each([
    ['ohne Zuordnung', [], report('bestanden'), []],
    ['mit nicht ausführbarem Test', mapping, report('nicht ausführbar'), []],
    ['mit übersprungenem Test', mapping, report('übersprungen'), []],
    ['ohne Testfall im Bericht', mapping, { exitCode: 1, cases: [], output: '' }, []],
    ['bei vorzeitigem Produktcode', mapping, report('fehlgeschlagen'), ['src/a.js']],
  ])('bleibt geschlossen %s', (_name, map, result, changed) => {
    expect(testFirstGate(applyTests([criterion], map, result), changed, isTest)).not.toEqual([]);
  });

  test('findet Tests auch mit vorangestelltem Gruppennamen', () => {
    const grouped = { exitCode: 0, output: '', cases: [{ name: 'Gruppe > a', status: 'bestanden' as const }] };
    expect(applyTests([criterion], mapping, grouped)[0]!.status).toBe('bestanden');
  });

  test('verlangt je Kriterium einen eigenen Test', () => {
    const second = { ...criterion, id: '#7-AK2' };
    const shared = [...mapping, { ...mapping[0]!, criterion: '#7-AK2' }];
    expect(testFirstGate(applyTests([criterion, second], shared, report('bestanden')), ['test/a.test.js'], isTest)).toHaveLength(1);
  });

  test('verlangt je Story eigene, geänderte Testdateien', () => {
    const other = { ...criterion, id: '#8-AK1', story: 8 };
    const both = { exitCode: 0, output: '', cases: [{ name: 'a', status: 'bestanden' as const }, { name: 'b', status: 'bestanden' as const }] };
    const gate = (file: string, changed: string[]) => testFirstGate(applyTests([criterion, other], [...mapping, { criterion: '#8-AK1', file, name: 'b' }], both), changed, isTest);
    expect(gate('test/b.test.js', ['test/a.test.js', 'test/b.test.js'])).toEqual([]);
    expect(gate('test/b.test.js', ['test/a.test.js'])).toEqual(['Story #8 hat keine neue oder geänderte Testdatei.']);
    expect(gate('test/a.test.js', ['test/a.test.js'])[0]).toContain('#7 und #8');
  });
});

describe('Tests einer Story', () => {
  test('dürfen nur für spätere Stories noch fehlschlagen', () => {
    const later = { ...criterion, id: '#8-AK1', story: 8 };
    const result = (a: 'bestanden' | 'fehlgeschlagen', c: 'bestanden' | 'fehlgeschlagen'): TestReport => ({ exitCode: 1, output: '', cases: [{ name: 'a', status: a }, { name: 'b', status: 'fehlgeschlagen' }, { name: 'c', status: c }] });
    const gate = (current: TestReport) => {
      const [own, pending] = applyTests([criterion, later], [...mapping, { criterion: '#8-AK1', file: 'test/b.test.js', name: 'b' }], current);
      return testsGreenGate([own!], current, [pending!]);
    };
    expect(gate(result('bestanden', 'bestanden'))).toEqual([]);
    expect(gate(result('fehlgeschlagen', 'bestanden'))).not.toEqual([]);
    expect(gate(result('bestanden', 'fehlgeschlagen'))).toEqual(['Test „c“: fehlgeschlagen']);
  });
});

describe('PR-Gate', () => {
  const finding = (changes: Partial<Finding> = {}): Finding => ({ id: '1', lens: 'design', severity: 'hinweis', title: 'X', detail: '', file: null, line: null, relatesTo: '#7', evidence: 'offen', ...changes });
  const round = (findings: Finding[] = [], commit = 'abc'): ReviewRound => ({
    number: 1, commit, lenses: LENSES.map(({ id }) => ({ lens: id, state: 'fertig', checked: 'x', notChecked: '', findings: findings.filter((entry) => entry.lens === id) })),
  });
  const input = { head: 'abc', criteria: applyTests([criterion], mapping, report('bestanden')), report: report('bestanden'), rounds: [round()], accepted: [] };

  test('öffnet sich nach vollständiger Runde auf demselben Stand', () => {
    expect(pullRequestGate(input)).toEqual([]);
  });

  test('bleibt ohne Runde, mit veralteter oder unvollständiger Runde geschlossen', () => {
    const incomplete = round();
    incomplete.lenses[11]!.state = 'fehler';
    for (const rounds of [[], [round([], 'alt')], [incomplete]]) expect(pullRequestGate({ ...input, rounds })).not.toEqual([]);
  });

  test('bleibt bei fehlschlagendem Test geschlossen', () => {
    expect(pullRequestGate({ ...input, criteria: applyTests([criterion], mapping, report('fehlgeschlagen')), report: report('fehlgeschlagen') })).not.toEqual([]);
  });

  test('verlangt für Hinweise eine begründete Akzeptanz', () => {
    const open = finding();
    const rounds = [round([open])];
    expect(pullRequestGate({ ...input, rounds })).toHaveLength(1);
    expect(pullRequestGate({ ...input, rounds, accepted: [{ finding: open, reason: ' ', acceptedBy: 'p' }] })).toHaveLength(1);
    expect(pullRequestGate({ ...input, rounds, accepted: [{ finding: open, reason: 'später', acceptedBy: 'p' }] })).toEqual([]);
  });

  test('lässt Security-Blocker auch mit Akzeptanz nicht durch', () => {
    const blocker = finding({ lens: 'security', severity: 'blocker' });
    expect(pullRequestGate({ ...input, rounds: [round([blocker])], accepted: [{ finding: blocker, reason: 'egal', acceptedBy: 'p' }] })).toEqual(['Security-Blocker: X']);
  });

  test('erkennt Stillstand unabhängig von Zeilennummern', () => {
    const before = [finding({ line: 1 })];
    expect(noProgress(before, [finding({ line: 9 }), finding({ title: 'Y' })])).toBe(true);
    expect(noProgress(before, [finding({ title: 'Y' })])).toBe(false);
  });
});
