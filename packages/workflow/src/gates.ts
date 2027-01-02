import type { AcceptedFinding, Criterion, CriterionState, Finding, ReviewRound } from './model.ts';
import type { TestReport } from './ports.ts';
import { LENSES, SECURITY_LENS } from './lenses.ts';

/**
 * Entscheidungsrelevante Schranken als reine Funktionen. Eine leere Liste heißt „offen“,
 * sonst stehen dort die Gründe. Sie sind die Vorlage für die formale Prüfung nach CC-002.
 */

export interface TestMapping {
  criterion: string;
  file: string;
  name: string;
}

/** Vitest und Jest stellen im Bericht die Namen der umgebenden Gruppen voran: `Gruppe > Test`. */
const isTest = (reported: string, name: string) => reported === name || reported.endsWith(` > ${name}`);

export function applyTests(criteria: readonly Criterion[], mapping: readonly TestMapping[], report: TestReport): CriterionState[] {
  return criteria.map((criterion) => {
    const test = mapping.find((entry) => entry.criterion === criterion.id);
    if (!test) return { ...criterion, test: null, status: null };
    const matches = report.cases.filter((entry) => isTest(entry.name, test.name));
    const status = matches.length === 0 || matches.some((entry) => entry.status === 'übersprungen' || entry.status === 'nicht ausführbar')
      ? 'nicht ausführbar'
      : matches.every((entry) => entry.status === 'bestanden') ? 'bestanden' : 'fehlgeschlagen';
    return { ...criterion, test: { file: test.file, name: test.name }, status };
  });
}

/** Test first Gate: Tests für alle Kriterien, technisch ausführbar, noch kein Produktcode. */
export function testFirstGate(criteria: readonly CriterionState[], changedFiles: readonly string[], isTestFile: (path: string) => boolean, reproduce = false): string[] {
  const reasons: string[] = [];
  // Bei einem Bug muss der Fehler nachgewiesen sein, bevor er behoben wird.
  if (reproduce && !criteria.some((criterion) => criterion.status === 'fehlgeschlagen')) {
    reasons.push('Kein Test schlägt fehl, der Fehler ist damit nicht nachgewiesen. Deckt kein Kriterium ihn ab, muss die Person es in der Story oder auf der Seite QR-* ergänzen.');
  }
  if (criteria.length === 0) reasons.push('Es gibt keine Akzeptanzkriterien.');
  const names = new Map<string, string>();
  for (const criterion of criteria) {
    if (!criterion.test) {
      reasons.push(`${criterion.id} ist keinem Test zugeordnet.`);
      continue;
    }
    const other = names.get(criterion.test.name);
    if (other) reasons.push(`${criterion.id} und ${other} nutzen denselben Testnamen „${criterion.test.name}“.`);
    names.set(criterion.test.name, criterion.id);
    if (!isTestFile(criterion.test.file)) reasons.push(`${criterion.id}: „${criterion.test.file}“ ist keine Testdatei.`);
    if (criterion.status === 'nicht ausführbar') reasons.push(`${criterion.id}: Der Test „${criterion.test.name}“ ist nicht ausführbar.`);
  }
  // Jede Story wird ein eigener Commit und bringt ihre Tests mit.
  for (const story of new Set(criteria.map((criterion) => criterion.story))) {
    const files = new Set(criteria.flatMap((criterion) => (criterion.story === story && criterion.test ? [criterion.test.file] : [])));
    if (files.size && ![...files].some((file) => changedFiles.includes(file))) reasons.push(`Story #${story} hat keine neue oder geänderte Testdatei.`);
    for (const file of files) {
      const other = criteria.find((criterion) => criterion.story < story && criterion.test?.file === file);
      if (other) reasons.push(`„${file}“ enthält Tests der Stories #${other.story} und #${story}. Jede Story braucht eigene Testdateien.`);
    }
  }
  for (const file of changedFiles) {
    if (!isTestFile(file)) reasons.push(`Produktcode vor den Tests geändert: ${file}`);
  }
  return reasons;
}

/** Vor Review und PR müssen alle Tests laufen und bestehen. `pending`: Kriterien von Stories, die erst danach an der Reihe sind. */
export function testsGreenGate(criteria: readonly CriterionState[], report: TestReport, pending: readonly CriterionState[] = []): string[] {
  const reasons = criteria
    .filter((criterion) => criterion.status !== 'bestanden')
    .map((criterion) => `${criterion.id}: ${criterion.status ?? 'ohne Test'}`);
  for (const entry of report.cases) {
    if (pending.some((criterion) => criterion.test && isTest(entry.name, criterion.test.name))) continue;
    if (entry.status === 'fehlgeschlagen' || entry.status === 'nicht ausführbar') reasons.push(`Test „${entry.name}“: ${entry.status}`);
  }
  if (report.exitCode !== 0 && reasons.length === 0 && pending.every((criterion) => criterion.status === 'bestanden')) reasons.push(`Testbefehl endete mit Code ${report.exitCode}.`);
  return reasons;
}

/**
 * Ein Chore ändert kein Verhalten: Was vorher bestand, muss weiter bestehen, und bestehende Testdateien bleiben, wie sie sind.
 * `changedTests`: Testdateien, die es schon vor dem Run gab und die er geändert oder entfernt hat.
 */
export function unchangedBehaviourGate(before: TestReport, after: TestReport, changedTests: readonly string[]): string[] {
  const count = new Map<string, number>();
  for (const { name, status } of after.cases) if (status === 'bestanden') count.set(name, (count.get(name) ?? 0) + 1);
  const missing = before.cases.filter(({ name, status }) => {
    if (status !== 'bestanden') return false;
    const left = count.get(name) ?? 0;
    count.set(name, left - 1);
    return left <= 0;
  });
  return [
    ...missing.map(({ name }) => `Test „${name}“ bestand vorher und besteht nicht mehr.`),
    ...changedTests.map((file) => `Bestehende Testdatei geändert: ${file}`),
  ];
}

/** PR-Gate: vollständige letzte Runde auf genau dem Stand, der eingereicht wird. */
export function pullRequestGate(input: {
  head: string;
  criteria: readonly CriterionState[];
  report: TestReport;
  rounds: readonly ReviewRound[];
  accepted: readonly AcceptedFinding[];
}): string[] {
  const reasons = testsGreenGate(input.criteria, input.report);
  const round = input.rounds.at(-1);
  if (!round) return [...reasons, 'Es gab keine Review-Runde.'];
  if (round.commit !== input.head) reasons.push('Die letzte Review-Runde prüfte einen anderen Stand.');
  for (const lens of LENSES) {
    if (round.lenses.find((entry) => entry.lens === lens.id)?.state !== 'fertig') reasons.push(`Review „${lens.title}“ ist nicht abgeschlossen.`);
  }
  const accepted = new Map(input.accepted.map((entry) => [fingerprint(entry.finding), entry]));
  for (const finding of round.lenses.flatMap((entry) => entry.findings)) {
    if (finding.severity === 'blocker') reasons.push(`${finding.lens === SECURITY_LENS ? 'Security-Blocker' : 'Blocker'}: ${finding.title}`);
    else if (!accepted.get(fingerprint(finding))?.reason.trim()) reasons.push(`Offenes Finding ohne begründete Akzeptanz: ${finding.title}`);
  }
  return reasons;
}

/** Gleichheit ohne Zeilennummer, weil Korrekturen Zeilen verschieben. */
export function fingerprint(finding: Pick<Finding, 'lens' | 'severity' | 'file' | 'title'>): string {
  return [finding.lens, finding.severity, finding.file ?? '', finding.title.trim().toLowerCase()].join('|');
}

/** Stagnation: Die Runde brachte keinen Fortschritt, wenn kein früherer Befund verschwunden ist. */
export function noProgress(previous: readonly Finding[] | null, current: readonly Finding[]): boolean {
  if (!previous || previous.length === 0 || current.length === 0) return false;
  const now = new Set(current.map(fingerprint));
  return previous.every((finding) => now.has(fingerprint(finding)));
}
