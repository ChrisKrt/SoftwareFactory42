import { plainTitle } from './commit-message.ts';
import type { Implementation } from './contracts.ts';
import { LENSES } from './lenses.ts';
import type { PlanningMode, RunState } from './model.ts';
import { specReferences } from './story.ts';
import type { Assignment } from './prompts.ts';

/** Eine Zeile Text aus Agentenausgaben: keine Umbrüche, keine @-Erwähnungen, kein HTML, keine Autolinks auf Issues. */
function line(text: string): string {
  return text.replace(/\s+/g, ' ').replaceAll('<', '&lt;').replaceAll('|', '\\|').replace(/@(?=\w)/g, '@\u200b').trim();
}

function bullets(items: readonly string[], empty: string): string {
  return items.length ? items.map((item) => `- ${line(item)}`).join('\n') : empty;
}

export function pullRequestTitle(state: RunState): string {
  return `feat(#${state.feature.number}): ${plainTitle(state.feature.title)}`;
}

const PLANNING: Record<PlanningMode, string> = {
  'mit-review': 'mit Plan und Planreview', 'ohne-review': 'mit Plan, Planreview übersprungen', ohne: 'Plan und Planreview übersprungen',
};

/** Inhalte nach Abschnitt 9 des Konzepts. Verweise statt „Closes“, denn Issues schließt die Person. */
export function pullRequestBody(state: RunState, result: Implementation, assignment: Assignment, changedTests: readonly string[]): string {
  const refs = [...new Set([assignment.feature, ...assignment.stories].flatMap((ticket) => specReferences(ticket.body)))];
  const round = state.rounds.at(-1)!;
  const deviations = [
    ...result.deviations,
    ...changedTests.map((file) => `Akzeptanztest nach dem Test first Gate geändert: ${file}`),
  ];
  return `## Beschreibung

${line(result.summary)}

- Feature: #${state.feature.number}
${state.stories.map((story) => [`- Story: #${story.number}`, ...story.tasks.map((task) => `  - Task: #${task.number} ${line(task.title)}`)].join('\n')).join('\n')}
- systems42: ${refs.join(', ') || 'keine Verknüpfung'}
- Gestartet und verantwortet von: ${state.startedBy}
- Planung: ${PLANNING[state.planning]}

## Risiko

- **Most critical change:** ${line(result.mostCriticalChange)}
- **Blast Radius:** ${line(result.blastRadius)}
- **Risk Score:** ${result.riskScore} von 10 (Einschätzung des Agenten, keine Freigabe)

## Annahmen

${bullets(result.assumptions, 'Keine genannt.')}

## Abweichungen

${bullets(deviations, 'Keine.')}

## Tests

| Kriterium | Test | Ergebnis |
| --- | --- | --- |
${state.criteria.map((entry) => `| ${entry.id} ${line(entry.title)} | ${line(entry.test?.name ?? 'keiner')} | ${entry.status ?? 'keins'} |`).join('\n')}

## Reviews

${state.rounds.length} ${state.rounds.length === 1 ? 'Runde' : 'Runden'}, zuletzt alle zwölf Linsen ohne Blocker.

| Linse | Geprüft | Nicht geprüft |
| --- | --- | --- |
${LENSES.map((lens) => {
    const entry = round.lenses.find((candidate) => candidate.lens === lens.id);
    return `| ${lens.title} | ${line(entry?.checked ?? '')} | ${line(entry?.notChecked ?? '') || 'nichts genannt'} |`;
  }).join('\n')}

### Akzeptierte offene Findings

${bullets(state.accepted.map((entry) => `${entry.finding.title} (${entry.finding.evidence}). Akzeptiert von ${entry.acceptedBy}: ${entry.reason}`), 'Keine.')}
`;
}
