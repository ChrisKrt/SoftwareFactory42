import { plainTitle, safeLine } from './commit-message.ts';
import type { Implementation } from './contracts.ts';
import { LENSES } from './lenses.ts';
import type { Language, PlanningMode, RunState, TestStatus } from './model.ts';
import type { Assignment } from './prompts.ts';
import { fillTemplate } from './pull-request-template.ts';
import type { SpecChange } from './spec-changes.ts';
import { specReferences } from './story.ts';

/** Eine Zeile Text aus Agentenausgaben: keine Umbrüche, keine @-Erwähnungen, kein HTML, kein „closes #1“. */
function line(text: string): string {
  return safeLine(text).replaceAll('<', '&lt;').replaceAll('|', '\\|');
}

function bullets(items: readonly string[], empty: string): string {
  return items.length ? items.map((item) => `- ${line(item)}`).join('\n') : empty;
}

/** Der Zaun ist länger als jeder im Text, damit der Text den Block nicht beenden kann. */
function gherkin(text: string): string {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return `${fence}gherkin\n${text}\n${fence}`;
}

export function pullRequestTitle(state: RunState): string {
  return `${{ feature: 'feat', bug: 'fix', chore: 'chore' }[state.kind]}(#${state.feature.number}): ${plainTitle(state.feature.title)}`;
}

interface Texts {
  planning: Record<PlanningMode, string>;
  status: Record<TestStatus, string>;
  change: Record<SpecChange['kind'], string>;
  [key: string]: string | Record<string, string>;
}

const DE = {
  planning: { 'mit-review': 'mit Plan und Planreview', 'ohne-review': 'mit Plan, Planreview übersprungen', ohne: 'Plan und Planreview übersprungen' },
  status: { bestanden: 'bestanden', fehlgeschlagen: 'fehlgeschlagen', 'nicht ausführbar': 'nicht ausführbar' },
  change: { neu: 'neu', geändert: 'geändert', entfernt: 'entfernt' },
  spec: 'Spezifikation', noRefs: 'keine Verknüpfung', startedBy: 'Gestartet und verantwortet von', plan: 'Planung',
  start: 'Anwendung starten', noStart: 'Der Agent nennt keine Schritte zum Starten.', criteria: 'Akzeptanzkriterien im Wortlaut der Stories',
  violated: 'Verletzt', unchanged: 'Tests, die vorher bestanden, bestehen weiter. Bestehende Testdateien sind unverändert.', failed: 'Vor der Korrektur fehlgeschlagen', verbatim: 'Alle Kriterien stehen unter den Schritten.',
  noVisible: 'Keine sichtbare Änderung.', noReason: 'Der Agent nennt keinen Grund.', noImage: 'Bild fehlt', unknownProblem: 'nicht aufgenommen',
  blast: 'Blast Radius', risk: 'Risk Score', riskNote: 'von 10 (Einschätzung des Agenten, keine Freigabe)',
  noChecks: 'Der Agent nennt nichts.', lensGaps: 'Von den Reviews nicht geprüft', noAssumptions: 'Der Agent nennt keine.',
  noSpec: 'Dieser PR ändert keine Seite der Spezifikation.', changedCriteria: 'Dieser PR ändert bestehende Akzeptanzkriterien oder Qualitätsszenarien. Bitte zuerst prüfen.',
  before: 'Vorher', after: 'Nachher', removed: 'Entfernt. Vorher', added: 'Neues Kriterium', openSpec: 'Noch offen', noOpenSpec: 'Der Agent nennt keine weiteren Lücken.',
  deviations: 'Abweichungen', none: 'Keine.', changedTest: 'Akzeptanztest nach dem Test first Gate geändert',
  criterion: 'Kriterium', result: 'Ergebnis', noTest: 'keiner', noResult: 'keins', round: 'Runde', rounds: 'Runden', clean: 'zuletzt alle zwölf Linsen ohne Blocker.',
  lens: 'Linse', checked: 'Geprüft', accepted: 'Akzeptierte offene Findings', acceptedBy: 'Akzeptiert von',
} satisfies Texts;

const EN: typeof DE = {
  planning: { 'mit-review': 'with plan and plan review', 'ohne-review': 'with plan, plan review skipped', ohne: 'plan and plan review skipped' },
  status: { bestanden: 'passed', fehlgeschlagen: 'failed', 'nicht ausführbar': 'not runnable' },
  change: { neu: 'new', geändert: 'changed', entfernt: 'removed' },
  spec: 'Specification', noRefs: 'not linked', startedBy: 'Started and owned by', plan: 'Planning',
  start: 'Start the application', noStart: 'The agent names no steps to start it.', criteria: 'Acceptance criteria, word for word from the stories',
  violated: 'Violated', unchanged: 'tests that passed before still pass. Existing test files are unchanged.', failed: 'Failed before the fix', verbatim: 'All criteria are listed with the steps.',
  noVisible: 'No visible change.', noReason: 'The agent gives no reason.', noImage: 'Picture missing', unknownProblem: 'not taken',
  blast: 'Blast radius', risk: 'Risk score', riskNote: 'out of 10 (the agent\'s estimate, not an approval)',
  noChecks: 'The agent names nothing.', lensGaps: 'Not checked by the reviews', noAssumptions: 'The agent names none.',
  noSpec: 'This pull request changes no page of the specification.', changedCriteria: 'This pull request changes existing acceptance criteria or quality scenarios. Please check them first.',
  before: 'Before', after: 'After', removed: 'Removed. Before', added: 'New criterion', openSpec: 'Still open', noOpenSpec: 'The agent names no further gaps.',
  deviations: 'Deviations', none: 'None.', changedTest: 'Acceptance test changed after the test first gate',
  criterion: 'Criterion', result: 'Result', noTest: 'none', noResult: 'none', round: 'round', rounds: 'rounds', clean: 'all twelve lenses without a blocker in the last one.',
  lens: 'Lens', checked: 'Checked', accepted: 'Accepted open findings', acceptedBy: 'Accepted by',
};

const TEXTS: Record<Language, typeof DE> = { de: DE, en: EN };

export interface PullRequestInput {
  state: RunState;
  result: Implementation;
  assignment: Assignment;
  template: string;
  changedTests: readonly string[];
  specChanges: readonly SpecChange[];
  /** Adressen der Bilder nach Name. problem: warum Bilder fehlen. */
  screenshots: { urls: ReadonlyMap<string, string>; problem: string | null };
  /** Kriterien, deren Test vor der Korrektur fehlschlug. */
  reproduced?: readonly string[];
  /** Nur bei einem Chore: so viele Tests bestanden vorher und bestehen weiter. */
  unchangedTests?: number;
}

/** Füllt die Vorlage des Repositories. Was nicht zutrifft, steht ausdrücklich da. GitHub schließt Stories und Tasks beim Merge. Das Feature schließt das Dashboard, sobald keine Story mehr offen ist. */
export function pullRequestBody({ state, result, assignment, template, changedTests, specChanges, screenshots, reproduced = [], unchangedTests = 0 }: PullRequestInput): string {
  const t = TEXTS[assignment.language];
  const violated = assignment.violated ?? [];
  const refs = [...new Set([assignment.feature, ...assignment.stories, ...violated].flatMap((ticket) => specReferences(ticket.body)))];
  const bug = state.kind === 'bug';
  const chore = state.kind === 'chore';
  const subject = bug || chore
    ? state.stories.flatMap((entry) => [`- ${bug ? 'Bug' : 'Chore'}: Closes #${entry.number}`, ...entry.tasks.map((task) => `  - Task: Closes #${task.number} ${line(task.title)}`)]).join('\n')
    : `- Feature: #${state.feature.number}\n${state.stories.map((story) => [`- Story: Closes #${story.number}`, ...story.tasks.map((task) => `  - Task: Closes #${task.number} ${line(task.title)}`)].join('\n')).join('\n')}`;
  const targets = [...violated.map((ticket) => `#${ticket.number}`), ...refs.filter((ref) => ref.startsWith('QR-'))];
  const round = state.rounds.at(-1)!;
  const lensTitle = (lens: (typeof LENSES)[number]) => (assignment.language === 'de' ? lens.title : lens.titleEn);
  const gaps = LENSES.flatMap((lens) => {
    const text = round.lenses.find((entry) => entry.lens === lens.id)?.notChecked.trim();
    return text ? [`${lensTitle(lens)}: ${text}`] : [];
  });
  return fillTemplate(template, {
    beschreibung: `${line(result.summary)}

${subject}
- ${t.spec}: ${refs.join(', ') || t.noRefs}
- ${t.startedBy}: ${state.startedBy}
- ${t.plan}: ${t.planning[state.planning]}`,

    kriterium: bug
      ? `${t.violated}: ${targets.join(', ')}\n\n**${t.failed}**\n\n${state.criteria.filter((entry) => reproduced.includes(entry.id)).map((entry) => `${entry.id}\n\n${gherkin(entry.gherkin)}`).join('\n\n')}`
      : '',

    schritte: `**${t.start}**

${result.startSteps.length ? result.startSteps.map((step, index) => `${index + 1}. ${line(step)}`).join('\n') : t.noStart}${chore ? '' : `

**${t.criteria}**

${state.criteria.map((entry) => `${entry.id}\n\n${gherkin(entry.gherkin)}`).join('\n\n')}`}`,

    screenshots: result.screenshots.length
      ? result.screenshots.map(({ name, title, explanation }) => {
          const url = screenshots.urls.get(name);
          const alt = line(title).replace(/[[\]]/g, '');
          return `### ${line(title)}\n\n${url ? `![${alt}](${url})` : `_${t.noImage}: ${line(screenshots.problem ?? t.unknownProblem)}_`}\n\n${line(explanation)}`;
        }).join('\n\n')
      : `${t.noVisible} ${line(result.noScreenshotsReason) || t.noReason}`,

    kritisch: `${line(result.mostCriticalChange)}

- **${t.blast}:** ${line(result.blastRadius)}
- **${t.risk}:** ${result.riskScore} ${t.riskNote}`,

    pruefen: `${bullets(result.technicalChecks, t.noChecks)}${gaps.length ? `\n\n**${t.lensGaps}**\n\n${bullets(gaps, '')}` : ''}`,

    annahmen: bullets(result.assumptions, t.noAssumptions),

    sys42: `${specSection(specChanges, result, t)}

**${t.openSpec}**

${bullets(result.openSpecGaps, t.noOpenSpec)}`,

    nachweise: `### ${t.deviations}

${bullets([...result.deviations, ...changedTests.map((file) => `${t.changedTest}: ${file}`)], t.none)}

### Tests

${chore ? `${unchangedTests} ${t.unchanged}` : `| ${t.criterion} | Test | ${t.result} |
| --- | --- | --- |
${state.criteria.map((entry) => `| ${entry.id} ${line(entry.title)} | ${line(entry.test?.name ?? t.noTest)} | ${entry.status ? t.status[entry.status] : t.noResult} |`).join('\n')}`}

### Reviews

${state.rounds.length} ${state.rounds.length === 1 ? t.round : t.rounds}, ${t.clean}

| ${t.lens} | ${t.checked} |
| --- | --- |
${LENSES.map((lens) => `| ${lensTitle(lens)} | ${line(round.lenses.find((entry) => entry.lens === lens.id)?.checked ?? '')} |`).join('\n')}

### ${t.accepted}

${bullets(state.accepted.map((entry) => `${entry.finding.title} (${entry.finding.evidence}). ${t.acceptedBy} ${entry.acceptedBy}: ${entry.reason}`), t.none)}`,
  });
}

/** Geänderte und entfernte Kriterien zuerst: Sie verschieben, woran die Person bisher gemessen hat. */
function specSection(changes: readonly SpecChange[], result: Implementation, t: typeof DE): string {
  if (!changes.length) return t.noSpec;
  const altered = changes.flatMap(({ path, criteria }) => criteria.filter(({ before }) => before !== null).map((entry) => ({ path, ...entry })));
  const reason = (path: string) => result.specChanges.find((entry) => path === entry.page || path.split('/').at(-1)!.startsWith(`${entry.page}-`))?.reason;
  return [
    ...(altered.length ? [`> [!WARNING]\n> **${t.changedCriteria}**`] : []),
    ...altered.map(({ path, title, before, after }) => [
      `**${line(title)}** (\`${path}\`)`,
      `${after === null ? t.removed : t.before}:`, gherkin(before!),
      ...(after === null ? [] : [`${t.after}:`, gherkin(after)]),
    ].join('\n\n')),
    changes.map(({ path, kind }) => `- \`${path}\` (${t.change[kind]}): ${line(reason(path) ?? '') || t.noReason}`).join('\n'),
    ...changes.flatMap(({ path, criteria }) => criteria.filter(({ before }) => before === null).map(({ after }) => `${t.added} (\`${path}\`):\n\n${gherkin(after!)}`)),
  ].join('\n\n');
}
