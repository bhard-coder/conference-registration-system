import { TicketTier } from '@prisma/client';

export interface TicketTierDefinition {
  tier: TicketTier;
  priceInr: number;
  label: string;
  description: string;
}

export const TICKET_TIERS: readonly TicketTierDefinition[] = [
  {
    tier: TicketTier.SESSION_ONLY,
    priceInr: 100,
    label: 'Session Pass',
    description: 'Attending session',
  },
  {
    tier: TicketTier.SESSION_WITH_QA,
    priceInr: 200,
    label: 'Session + Speaker Q&A',
    description: 'Attending session with raising query with guest speaker',
  },
  {
    tier: TicketTier.SESSION_QA_AND_FOOD,
    priceInr: 300,
    label: 'Session + Speaker Q&A + Food',
    description:
      'Includes food apart from attending session and raising query with guest speaker',
  },
] as const;

const PRICE_BY_TIER: Record<TicketTier, number> = {
  [TicketTier.SESSION_ONLY]: 100,
  [TicketTier.SESSION_WITH_QA]: 200,
  [TicketTier.SESSION_QA_AND_FOOD]: 300,
};

export function getTicketPriceInr(tier: TicketTier): number {
  return PRICE_BY_TIER[tier];
}

export function parseTicketTierInput(raw?: string): TicketTier | undefined {
  if (!raw || !raw.trim()) {
    return undefined;
  }
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (normalized === 'SESSION_ONLY' || normalized === 'SESSION PASS') {
    return TicketTier.SESSION_ONLY;
  }
  if (normalized === 'SESSION_WITH_QA' || normalized === 'SESSION + SPEAKER Q&A') {
    return TicketTier.SESSION_WITH_QA;
  }
  if (
    normalized === 'SESSION_QA_AND_FOOD' ||
    normalized === 'SESSION + SPEAKER Q&A + FOOD'
  ) {
    return TicketTier.SESSION_QA_AND_FOOD;
  }

  const numericMatch =
    /^(?:(?:RS|RE|INR)\.?\s*|₹\s*)?(100|200|300)(?:\.0+)?(?:\s*(?:INR|RS\.?|RE\.?|\/-|SESSION.*|PASS.*))?$/.exec(
      normalized
    );
  if (!numericMatch) {
    return undefined;
  }

  if (numericMatch[1] === '100') return TicketTier.SESSION_ONLY;
  if (numericMatch[1] === '200') return TicketTier.SESSION_WITH_QA;
  if (numericMatch[1] === '300') return TicketTier.SESSION_QA_AND_FOOD;
  return undefined;
}
