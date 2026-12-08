import { RANKS, SUITS } from '@/core';
import type { Card, Rank, Suit } from '@/core';
import type { HandFilterSpec } from '@/solutions';

export interface ParsedSearch {
  /** Empty for an empty or invalid search. */
  spec: Pick<HandFilterSpec, 'containsRanks' | 'containsCards'>;
  valid: boolean;
}

const INVALID: ParsedSearch = { spec: {}, valid: false };

/**
 * 'AK' = holds these ranks (repeats count), 'AsKs' = holds these cards, and the two mix: 'AsK'.
 * Case and spaces don't matter; rank and suit letters never collide.
 */
export function parseSearch(text: string): ParsedSearch {
  const chars = text.replace(/[\s,]/g, '');
  let ranks = '';
  const cards: Card[] = [];
  for (let i = 0; i < chars.length; i++) {
    const rank = (chars[i] as string).toUpperCase() as Rank;
    if (!RANKS.includes(rank)) return INVALID;
    ranks += rank;
    const suit = chars[i + 1]?.toLowerCase() as Suit | undefined;
    if (suit !== undefined && SUITS.includes(suit)) {
      cards.push(`${rank}${suit}`);
      i++;
    }
  }
  if (ranks.length > 4 || new Set(cards).size !== cards.length) return INVALID;
  return {
    valid: true,
    spec: {
      ...(ranks.length > cards.length && { containsRanks: ranks }),
      ...(cards.length > 0 && { containsCards: cards }),
    },
  };
}
