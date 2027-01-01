import { TASK_TYPE } from './model.ts';
import type { IssueType, Language } from './model.ts';

/** Form der Commits auf main (CON-004). Ablauf und CI-Prüfung nutzen dieselben Regeln. */

export const COMMIT_TYPES = { 'User Story': 'feat', Bug: 'fix', Chore: 'chore' } as const satisfies Partial<Record<IssueType, string>>;

export interface TicketCommit {
  type: (typeof COMMIT_TYPES)[keyof typeof COMMIT_TYPES];
  ticket: number;
  title: string;
}

/** Titel ohne das Präfix der Issue-Formulare, z. B. `[Story] `. */
export function plainTitle(title: string): string {
  return title.replace(/^\s*\[(?:Feature|Story|Bug|Chore)\]\s*/i, '').replace(/\s+/g, ' ').trim();
}

/** Eine Zeile aus Agentenausgaben. Erwähnungen und „closes #1“ hätten in Issues und auf main Folgen. */
export function safeLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
    .replace(/@(?=\w)/g, '@\u200b')
    .replace(/\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?=:?\s+\S*(?:#|\/issues\/)\d)/gi, '$1\u200b');
}

export function commitSubject({ type, ticket, title }: TicketCommit): string {
  return `${type}(#${ticket}): ${plainTitle(title)}`;
}

/** Tasks sind die Todos des Implementierungsagenten, jede mit eigenem Issue. */
export function taskLine(task: { number: number; title: string }): string {
  return `task(#${task.number}): ${safeLine(task.title)}`;
}

export function commitMessage(commit: TicketCommit & { description: string; tasks: readonly { number: number; title: string }[] }): string {
  return `${commitSubject(commit)}\n\n${safeLine(commit.description)}\n\n${commit.tasks.map(taskLine).join('\n')}`;
}

/** Liest einen Commit und nennt Verstöße gegen die Form. Die Sprache prüft sie nicht. */
export function parseCommit(message: string): { commit: TicketCommit | null; tasks: { number: number; title: string }[]; problems: string[] } {
  const [subject = '', blank = '', first = '', ...rest] = message.replaceAll('\r\n', '\n').trimEnd().split('\n');
  const match = /^(feat|fix|chore)\(#([1-9]\d*)\): (\S.*)$/.exec(subject);
  if (!match) return { commit: null, tasks: [], problems: ['Die erste Zeile braucht die Form feat(#Story): Titel, fix(#Bug): Titel oder chore(#Chore): Titel.'] };
  const commit = { type: match[1] as TicketCommit['type'], ticket: Number(match[2]), title: match[3]!.trim() };
  const problems: string[] = [];
  if (blank.trim()) problems.push('Nach der ersten Zeile fehlt eine Leerzeile.');
  if (!first.trim() || first.startsWith('task(')) problems.push('Unter der ersten Zeile fehlt eine Beschreibung.');
  const tasks: { number: number; title: string }[] = [];
  for (const entry of [first, ...rest].filter((text) => text.startsWith('task('))) {
    const task = /^task\(#([1-9]\d*)\): (\S.*)$/.exec(entry);
    if (!task) problems.push(`„${entry}“ braucht die Form task(#Nummer): Titel.`);
    else if (tasks.some(({ number }) => number === Number(task[1]))) problems.push(`Task #${task[1]} steht doppelt im Commit.`);
    else tasks.push({ number: Number(task[1]), title: task[2]!.trim() });
  }
  if (tasks.length === 0) problems.push('Es fehlt mindestens eine Task in der Form task(#Nummer): Titel.');
  return { commit, tasks, problems };
}

/** Issues, die GitHub beim Merge dieses PR schließt. Kommentare und Code zählen dort nicht. */
export function closedBy(body: string): Set<number> {
  const text = body.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/^ *(`{3,}|~{3,})[\s\S]*?(?:^ *\1|$(?![\s\S]))/gm, '').replace(/`[^`\n]*`/g, '');
  return new Set([...text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)\b/gi)].map(([, number]) => Number(number)));
}

/** Passt der Commit zu seinem Ticket? */
export function ticketProblems(commit: TicketCommit, ticket: { title: string; type: string | null }): string[] {
  const problems: string[] = [];
  const expected = Object.entries(COMMIT_TYPES).find(([type]) => type === ticket.type)?.[1];
  if (!expected) problems.push(`#${commit.ticket} ist keine User Story, kein Bug und kein Chore.`);
  else if (expected !== commit.type) problems.push(`#${commit.ticket} ist vom Typ ${ticket.type} und braucht ${expected} statt ${commit.type}.`);
  if (plainTitle(ticket.title) !== commit.title) problems.push(`Der Titel weicht vom Ticket ab. Erwartet: ${plainTitle(ticket.title)}`);
  return problems;
}

export function taskProblems(task: { number: number; title: string }, ticket: number, issue: { title: string; type: string | null; parent: number | null }): string[] {
  const problems: string[] = [];
  if (issue.type !== TASK_TYPE) problems.push(`#${task.number} ist nicht vom Typ ${TASK_TYPE}.`);
  if (issue.parent !== ticket) problems.push(`Task #${task.number} ist kein Sub-Issue von #${ticket}.`);
  if (issue.title.trim() !== task.title) problems.push(`Der Titel von Task #${task.number} weicht vom Issue ab. Erwartet: ${issue.title.trim()}`);
  return problems;
}

export const LANGUAGE_NAMES: Record<Language, string> = { de: 'Deutsch', en: 'Englisch' };
