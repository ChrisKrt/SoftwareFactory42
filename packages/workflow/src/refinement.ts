import { LOCK_LABEL } from './model.ts';
import type { IssueType, Ticket } from './model.ts';

/** Was ein Refinement-Auftrag ändern darf. Reine Regeln, die Schreibzugriffe macht das Dashboard. */

export interface ProposedChange {
  /** null legt ein neues Ticket an. */
  number: number | null;
  type: IssueType;
  title: string;
  body: string;
  reason: string;
}

export type CheckedChange = { ticket: Ticket } | { parent: number } | { problem: string };

/** Grund, warum ein Ticket nicht (mehr) refinert werden darf. Ab `Doing` ist Schluss, auch für Product Owner. */
export function refinementProblem(ticket: Ticket): string | null {
  if (!ticket.open) return `#${ticket.number} ist geschlossen.`;
  if (ticket.type === null) return `#${ticket.number} hat keinen Issue Type.`;
  if (ticket.labels.includes(LOCK_LABEL)) return `Der Inhalt von #${ticket.number} ist gesperrt.`;
  if (ticket.status !== null && ticket.status !== 'Backlog' && ticket.status !== 'Ready') return `#${ticket.number} steht auf „${ticket.status}“. Refinement geht nur vor „Doing“.`;
  return null;
}

/** Das Feature, zu dem ein Ticket gehört; ein Ticket ohne Feature steht für sich. */
export function familyOf(ticket: Pick<Ticket, 'number' | 'type' | 'parent'>): number {
  return ticket.type === 'Feature' ? ticket.number : ticket.parent ?? ticket.number;
}

/** Ein Feature-Auftrag umfasst alle seine Tickets, sonst nur das gewählte Ticket. */
export function refinementScope(topic: Ticket, tickets: readonly Ticket[]): Ticket[] {
  const children = topic.type === 'Feature' ? tickets.filter((entry) => entry.parent === topic.number && refinementProblem(entry) === null) : [];
  return [topic, ...children];
}

/** Neue Tickets entstehen nur unter dem Feature des Auftrags. */
export function creationParent(topic: Ticket, tickets: readonly Ticket[]): number | null {
  const feature = tickets.find((entry) => entry.number === familyOf(topic));
  return feature?.type === 'Feature' && refinementProblem(feature) === null ? feature.number : null;
}

export const sameContent = (a: Pick<Ticket, 'title' | 'body'>, b: Pick<Ticket, 'title' | 'body'>): boolean =>
  a.title === b.title && a.body.replaceAll('\r\n', '\n') === b.body.replaceAll('\r\n', '\n');

/**
 * Prüft einen Vorschlag gegen den aktuellen Stand in GitHub.
 * `seen` ist der Stand, den die KI kannte: Zwischenzeitliche Änderungen gehen vor.
 */
export function checkChange(change: ProposedChange, topicNumber: number, tickets: readonly Ticket[], seen: readonly Ticket[]): CheckedChange {
  const topic = tickets.find((entry) => entry.number === topicNumber);
  if (!topic) return { problem: `#${topicNumber} gibt es nicht mehr.` };
  const blocked = refinementProblem(topic);
  if (blocked) return { problem: blocked };
  if (change.number === null) {
    if (change.type !== 'User Story' && change.type !== 'Chore') return { problem: 'Im Refinement entstehen nur User Stories und vorbereitende Chores.' };
    const parent = creationParent(topic, tickets);
    return parent === null ? { problem: 'Neue Tickets brauchen ein Feature, das noch nicht in „Doing“ ist.' } : { parent };
  }
  const known = seen.find((entry) => entry.number === change.number);
  const ticket = tickets.find((entry) => entry.number === change.number);
  if (!known || !ticket) return { problem: 'Das Ticket gehört nicht zu diesem Auftrag.' };
  const problem = refinementProblem(ticket);
  if (problem) return { problem };
  if (ticket.type !== change.type) return { problem: 'Der Issue Type bleibt im Refinement unverändert.' };
  if (!sameContent(ticket, known)) return { problem: 'Das Ticket wurde inzwischen von jemand anderem geändert. Die KI sieht den neuen Stand bei der nächsten Antwort.' };
  return { ticket };
}
