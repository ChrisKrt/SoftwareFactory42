import { LOCK_LABEL, OBSOLETE_LABEL, inInbox } from './model.ts';
import type { Status, Ticket } from './model.ts';
import { missingFor } from './story.ts';
import type { Violable } from './story.ts';

export interface RoleAssignment {
  productOwners: string[];
  architectureLeads: string[];
}

/** Berechtigungen statt Rollen: nur sie erreichen die Oberfläche (SOL-001). */
export interface TicketPermissions {
  editContent: boolean;
  markObsolete: boolean;
  statuses: Status[];
}

export function mayEditLockedContent(login: string, roles: RoleAssignment): boolean {
  const wanted = login.toLowerCase();
  return [...roles.productOwners, ...roles.architectureLeads].some((entry) => entry.toLowerCase() === wanted);
}

/** Die Sperre überlebt ein Zurücksetzen auf `Ready`, deshalb zählt auch das Label. */
export function isContentLocked(ticket: Pick<Ticket, 'status' | 'labels' | 'type'>): boolean {
  if (ticket.type !== 'User Story') return false;
  return ticket.labels.includes(LOCK_LABEL) || ['Doing', 'In Review', 'Done'].includes(ticket.status ?? '');
}

const TRANSITIONS: Record<Status, Status[]> = {
  Backlog: ['Ready'],
  Ready: ['Backlog', 'Doing'],
  Doing: ['Ready', 'In Review'],
  'In Review': ['Doing', 'Done'],
  Done: [],
};

/** Erlaubte Statuswechsel von Hand. Features und Stories erreichen `Doing` nur über „Feature starten“. */
export function allowedStatuses(ticket: Ticket, violable: Violable): Status[] {
  // Aus der Inbox führt nur Übernehmen oder Ablehnen.
  if (!ticket.open || ticket.status === null) return [];
  const delegated = ticket.type === 'Feature' || ticket.type === 'User Story';
  return TRANSITIONS[ticket.status].filter((next) => {
    if (next === 'Doing' && delegated && ticket.status === 'Ready') return false;
    if (next === 'Ready' && ticket.status === 'Backlog') return missingFor(ticket, violable).length === 0;
    return true;
  });
}

export function permissionsFor(ticket: Ticket, login: string, roles: RoleAssignment, violable: Violable): TicketPermissions {
  return {
    editContent: ticket.open && (!isContentLocked(ticket) || mayEditLockedContent(login, roles)),
    markObsolete: ticket.open && !inInbox(ticket) && !ticket.labels.includes(OBSOLETE_LABEL),
    statuses: allowedStatuses(ticket, violable),
  };
}
