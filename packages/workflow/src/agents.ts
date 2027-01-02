import { inInbox } from './model.ts';
import type { Language, Ticket } from './model.ts';
import { SECURITY_HEADINGS } from './story.ts';
import type { ProposalKind } from './proposals.ts';

/** Ansicht des Dashboards. Jede hat ihren eigenen Chat und einen voreingestellten Agenten. */
export type View =
  | { kind: 'inbox' }
  | { kind: 'ticket'; number: number }
  | { kind: 'seite'; id: string }
  | { kind: 'pull-request'; number: number }
  /** Alle übrigen Seiten teilen sich einen Chat. */
  | { kind: 'sonst' };

export function viewKey(view: View): string {
  if (view.kind === 'ticket' || view.kind === 'pull-request') return `${view.kind}-${view.number}`;
  return view.kind === 'seite' ? `seite-${view.id}` : view.kind;
}

export const AGENT_IDS = ['inbox', 'refinement', 'spezifikation', 'review', 'security', 'allgemein'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export interface ChatAgent {
  title: Record<Language, string>;
  /** Was er vorschlagen darf. Alles andere verwirft das Dashboard, egal was die KI antwortet. */
  may: readonly ProposalKind[];
}

export const AGENTS: Readonly<Record<AgentId, ChatAgent>> = {
  inbox: { title: { de: 'Inbox-Agent', en: 'Inbox agent' }, may: ['einordnen', 'entwurf'] },
  refinement: { title: { de: 'Refinement-Agent', en: 'Refinement agent' }, may: ['ändern', 'anlegen', 'entwurf'] },
  spezifikation: { title: { de: 'Spezifikations-Agent', en: 'Specification agent' }, may: ['entwurf'] },
  review: { title: { de: 'Review-Agent', en: 'Review agent' }, may: ['entwurf'] },
  /** Ändert nur die Abschnitte aus SECURITY_HEADINGS. */
  security: { title: { de: 'Security-Experte', en: 'Security expert' }, may: ['ändern', 'entwurf'] },
  allgemein: { title: { de: 'Allgemeiner Agent', en: 'General agent' }, may: ['entwurf'] },
};

/**
 * Agenten für eine Ansicht, der voreingestellte zuerst. Maßgeblich ist nur, was offen und markiert ist,
 * nie der Inhalt eines Tickets oder einer Seite.
 */
export function agentsFor(view: View, ticket?: Pick<Ticket, 'open' | 'status' | 'type'>, section?: string | null): AgentId[] {
  switch (view.kind) {
    case 'inbox': return ['inbox', 'allgemein'];
    case 'seite': return ['spezifikation', 'allgemein'];
    case 'pull-request': return ['review', 'allgemein'];
    case 'sonst': return ['allgemein'];
    case 'ticket': {
      if (!ticket) return ['allgemein'];
      if (inInbox(ticket)) return ['inbox', 'allgemein'];
      if (ticket.type === null) return ['allgemein'];
      if (ticket.type !== 'User Story') return ['refinement', 'allgemein'];
      const marked = section != null && (SECURITY_HEADINGS as readonly string[]).includes(section);
      return marked ? ['security', 'refinement', 'allgemein'] : ['refinement', 'security', 'allgemein'];
    }
  }
}
