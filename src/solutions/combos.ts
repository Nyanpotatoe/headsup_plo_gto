/*
 * The 270,725 four-card combos as dense integer ids, so ranges can live in typed arrays.
 * A card code is `rankIndex * 4 + suitIndex` (suits c,d,h,s), which makes descending code order
 * identical to `sortByRankDesc`. Ids are the colexicographic rank of the codes.
 */
import { RANKS, SUITS, sortByRankDesc } from '@/core';
import type { Card, Hand, Rank, Suit } from '@/core';
import { assert } from '@/lib';

export const COMBO_COUNT = 270_725;

export const cardOfCode = (code: number): Card =>
  `${RANKS[code >> 2] as Rank}${SUITS[code & 3] as Suit}`;

export function codeOfCard(card: Card): number {
  return RANKS.indexOf(card[0] as Rank) * 4 + SUITS.indexOf(card[1] as Suit);
}

const binomials = (k: number): Int32Array => {
  const table = new Int32Array(52);
  for (let n = k; n < 52; n++) {
    let value = 1;
    for (let i = 0; i < k; i++) value = (value * (n - i)) / (i + 1);
    table[n] = Math.round(value);
  }
  return table;
};

const C4 = binomials(4);
const C3 = binomials(3);
const C2 = binomials(2);

/** Id of four distinct card codes given in any order. */
export function comboOfCodes(a: number, b: number, c: number, d: number): number {
  // A five-comparator sorting network: this runs for every combo and suit permutation.
  const hi1 = Math.max(a, b);
  const lo1 = Math.min(a, b);
  const hi2 = Math.max(c, d);
  const lo2 = Math.min(c, d);
  const first = Math.max(hi1, hi2);
  const fourth = Math.min(lo1, lo2);
  const mid1 = Math.min(hi1, hi2);
  const mid2 = Math.max(lo1, lo2);
  const second = Math.max(mid1, mid2);
  const third = Math.min(mid1, mid2);
  return (C4[first] as number) + (C3[second] as number) + (C2[third] as number) + fourth;
}

let codes: Uint8Array | null = null;

/** Four codes per combo, highest first. Built on first use. */
export function comboCodes(): Uint8Array {
  if (codes) return codes;
  const table = new Uint8Array(COMBO_COUNT * 4);
  let o = 0;
  for (let a = 3; a < 52; a++)
    for (let b = 2; b < a; b++)
      for (let c = 1; c < b; c++)
        for (let d = 0; d < c; d++) {
          table[o++] = a;
          table[o++] = b;
          table[o++] = c;
          table[o++] = d;
        }
  codes = table;
  return table;
}

const hands: (Hand | undefined)[] = [];

/** The combo's cards sorted by rank descending. Instances are shared between calls. */
export function handOfCombo(id: number): Hand {
  let hand = hands[id];
  if (!hand) {
    const table = comboCodes();
    const o = id * 4;
    hand = Object.freeze([
      cardOfCode(table[o] as number),
      cardOfCode(table[o + 1] as number),
      cardOfCode(table[o + 2] as number),
      cardOfCode(table[o + 3] as number),
    ] as const);
    hands[id] = hand;
  }
  return hand;
}

export function comboOfHand(hand: Hand): number {
  const [a, b, c, d] = sortByRankDesc(hand).map(codeOfCard) as [number, number, number, number];
  assert(a > b && b > c && c > d && d >= 0, `invalid hand: "${hand.join('')}"`);
  return comboOfCodes(a, b, c, d);
}
