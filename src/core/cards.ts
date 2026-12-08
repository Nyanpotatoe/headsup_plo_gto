import { assert } from '@/lib';
import type { Card, Hand, Rank, Suit } from './types';

/** Lowest to highest. */
export const RANKS: readonly Rank[] = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'T',
  'J',
  'Q',
  'K',
  'A',
];

export const SUITS: readonly Suit[] = ['c', 'd', 'h', 's'];

export function rankValue(rank: Rank): number {
  return RANKS.indexOf(rank) + 2;
}

export function isCard(s: unknown): s is Card {
  return (
    typeof s === 'string' &&
    s.length === 2 &&
    RANKS.includes(s[0] as Rank) &&
    SUITS.includes(s[1] as Suit)
  );
}

export function parseCard(s: string): Card {
  assert(isCard(s), `invalid card: "${s}"`);
  return s;
}

/** Accepts "AsKd7c", "As Kd 7c" or any mix of the two. Does not reject duplicates. */
export function parseCards(s: string): Card[] {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((token) => {
      assert(token.length % 2 === 0, `invalid cards: "${s}"`);
      return (token.match(/../g) ?? []).map(parseCard);
    });
}

export function parseHand(s: string): Hand {
  const cards = parseCards(s);
  assert(cards.length === 4, `a hand needs 4 cards: "${s}"`);
  assert(new Set(cards).size === 4, `duplicate card in hand: "${s}"`);
  return cards as [Card, Card, Card, Card];
}

export function formatCards(cards: readonly Card[]): string {
  return cards.join('');
}

export function fullDeck(): Card[] {
  return RANKS.flatMap((rank) => SUITS.map((suit): Card => `${rank}${suit}`));
}

export function removeDead(deck: readonly Card[], dead: readonly Card[]): Card[] {
  const gone = new Set(dead);
  return deck.filter((card) => !gone.has(card));
}

/** All k-element combinations, preserving input order within and across combinations. */
export function* iterCombinations<T>(arr: readonly T[], k: number): Generator<T[]> {
  assert(Number.isInteger(k) && k >= 0, `combinations: invalid k ${k}`);
  const n = arr.length;
  if (k > n) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  for (;;) {
    yield idx.map((i) => arr[i] as T);
    let pos = k - 1;
    while (pos >= 0 && idx[pos] === n - k + pos) pos--;
    if (pos < 0) return;
    let value = (idx[pos] as number) + 1;
    for (let j = pos; j < k; j++) idx[j] = value++;
  }
}

export function combinations<T>(arr: readonly T[], k: number): T[][] {
  return Array.from(iterCombinations(arr, k));
}

/** Suit order used only to break rank ties, so sorting is independent of input order. */
const SUIT_PRIORITY: Readonly<Record<Suit, number>> = { s: 3, h: 2, d: 1, c: 0 };

/** Returns a new array: rank descending, equal ranks ordered s, h, d, c. */
export function sortByRankDesc(cards: readonly Card[]): Card[] {
  return [...cards].sort(
    (a, b) =>
      rankValue(b[0] as Rank) - rankValue(a[0] as Rank) ||
      SUIT_PRIORITY[b[1] as Suit] - SUIT_PRIORITY[a[1] as Suit],
  );
}
