import { assert } from '@/lib';
import { fullDeck } from './cards';
import type { Card } from './types';

/*
 * Numeric cards for hot loops: rankIndex * 4 + suitIndex, with rankIndex 0 (deuce) .. 12 (ace) and
 * suits in SUITS order. This is exactly the order of fullDeck().
 */
const DECK: readonly Card[] = fullDeck();
const CODES: ReadonlyMap<string, number> = new Map(DECK.map((card, code) => [card, code]));

export function cardCode(card: Card): number {
  const code = CODES.get(card);
  assert(code !== undefined, `invalid card: "${card}"`);
  return code;
}

export function codeCard(code: number): Card {
  const card = DECK[code];
  assert(card !== undefined, `invalid card code: ${code}`);
  return card;
}

export function toCodes(cards: readonly Card[]): Uint8Array {
  const codes = new Uint8Array(cards.length);
  for (let i = 0; i < cards.length; i++) codes[i] = cardCode(cards[i] as Card);
  return codes;
}

/** Codes of cards that must all be different, e.g. a hand together with a board. */
export function toDistinctCodes(cards: readonly Card[]): Uint8Array {
  assert(new Set(cards).size === cards.length, `duplicate card in: ${cards.join(' ')}`);
  return toCodes(cards);
}
