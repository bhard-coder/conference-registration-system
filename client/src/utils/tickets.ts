import type { TicketTier } from '../types/domain';

export interface SessionTicketOption {
  tier: TicketTier;
  priceInr: number;
  label: string;
  description: string;
}

export const SESSION_TICKETS: readonly SessionTicketOption[] = [
  {
    tier: 'SESSION_ONLY',
    priceInr: 100,
    label: 'Session Pass',
    description: 'Attending session',
  },
  {
    tier: 'SESSION_WITH_QA',
    priceInr: 200,
    label: 'Session + Speaker Q&A',
    description: 'Attending session with raising query with guest speaker',
  },
  {
    tier: 'SESSION_QA_AND_FOOD',
    priceInr: 300,
    label: 'Session + Speaker Q&A + Food',
    description:
      'Includes food apart from attending session and raising query with guest speaker',
  },
] as const;

const TICKET_BY_TIER: Record<TicketTier, SessionTicketOption> = {
  SESSION_ONLY: SESSION_TICKETS[0],
  SESSION_WITH_QA: SESSION_TICKETS[1],
  SESSION_QA_AND_FOOD: SESSION_TICKETS[2],
};

export function formatTicketLabel(tier?: TicketTier, priceInr?: number): string {
  const resolved = tier ? TICKET_BY_TIER[tier] : TICKET_BY_TIER.SESSION_ONLY;
  const price = priceInr ?? resolved.priceInr;
  return `Rs. ${price} — ${resolved.label}`;
}
