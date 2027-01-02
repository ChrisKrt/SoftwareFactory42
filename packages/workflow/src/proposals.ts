import type { ExpertId } from './experts.ts';
import { ISSUE_TYPES, inInbox } from './model.ts';
import type { IssueType, Ticket, TicketRef } from './model.ts';
import { sameContent } from './refinement.ts';

/** Was ein Agent vorschlagen kann. Geschrieben wird erst, wenn die Person übernimmt. */
export type ProposalKind = 'ändern' | 'anlegen' | 'einordnen' | 'entwurf';

export const CATEGORIES = [...ISSUE_TYPES, 'Offene Frage', 'Duplikat'] as const;
/** Einordnung eines Tickets der Inbox. */
export type Category = (typeof CATEGORIES)[number];

export interface Content {
  title: string;
  body: string;
}

interface Base {
  id: string;
  state: 'offen' | 'übernommen' | 'verworfen';
  /** Warum das Übernehmen zuletzt scheiterte. */
  problem: string | null;
  reason: string;
  /** Experten, die der Agent hinzugezogen hat. */
  experts: ExpertId[];
  /** Geändertes oder entstandenes Ticket, sobald übernommen. */
  result: TicketRef | null;
}

export type ProposalContent =
  | { kind: 'ändern'; number: number; type: IssueType; before: Content; after: Content }
  /** `parent` ist das Feature. In Gesprächen aus älteren Fassungen fehlt es. */
  | { kind: 'anlegen'; type: IssueType; parent: number | null; after: Content }
  | {
    kind: 'einordnen'; number: number; category: Category;
    /** Nur bei `Duplikat`. */
    duplicateOf: number | null;
    /** Feature, zu dem das Ticket passt. */
    parent: number | null;
    /** Nur bei `Bug`: verletzte User Story (`#12`) oder Qualitätsanforderung (`QR-001`). null: Keine passt. */
    violates: string | null;
    /** Inhalt, den der Agent kannte. */
    before: Content;
  }
  /** Ticket für die Inbox. */
  | { kind: 'entwurf'; after: Content };

export type Proposal = Base & ProposalContent;
export type Sorting = Extract<Proposal, { kind: 'einordnen' }>;

/** Das Ticket ist nicht mehr so, wie der Agent es beurteilt hat. */
export const isOutdated = (sorting: Sorting, ticket: Ticket): boolean => !inInbox(ticket) || !sameContent(ticket, sorting.before);

interface Talk {
  id: string;
  messages: readonly { at: string; proposals: readonly Proposal[] }[];
}

/** Jüngste Einordnung je Ticket. Eine verworfene blendet auch ältere aus. */
export function latestSortings(conversations: readonly Talk[]): Map<number, { conversation: string; sorting: Sorting }> {
  const found = new Map<number, { conversation: string; sorting: Sorting; at: string }>();
  for (const { id, messages } of conversations) {
    for (const { at, proposals } of messages) {
      for (const sorting of proposals) {
        if (sorting.kind !== 'einordnen') continue;
        const known = found.get(sorting.number);
        if (!known || known.at <= at) found.set(sorting.number, { conversation: id, sorting, at });
      }
    }
  }
  return new Map([...found].filter(([, { sorting }]) => sorting.state === 'offen').map(([number, { conversation, sorting }]) => [number, { conversation, sorting }]));
}
