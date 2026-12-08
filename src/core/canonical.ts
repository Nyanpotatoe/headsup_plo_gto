import { assert } from '@/lib';
import { RANKS, iterCombinations, parseHand } from './cards';
import { toDistinctCodes } from './codes';
import type { Board, Hand, HandKey, Suit } from './types';

/** Canonical suit letters, handed out in this order. */
const CANONICAL_SUITS: readonly Suit[] = ['s', 'h', 'd', 'c'];

/** Rank masks per suit for one group of cards (a street, or the hand). */
function suitMasks(codes: Uint8Array): number[] {
  const masks = [0, 0, 0, 0];
  for (const code of codes) masks[code & 3] = (masks[code & 3] as number) | (1 << (code >> 2));
  return masks;
}

/** Original suit indices in canonical order: larger masks first, earlier groups deciding. */
function suitOrder(groups: readonly (readonly number[])[]): number[] {
  return [0, 1, 2, 3].sort((a, b) => {
    for (const masks of groups) {
      const difference = (masks[b] as number) - (masks[a] as number);
      if (difference !== 0) return difference;
    }
    return 0;
  });
}

/** Cards of one group, rank descending, equal ranks in canonical suit order. */
function spell(masks: readonly number[], order: readonly number[]): string {
  let out = '';
  for (let rank = RANKS.length - 1; rank >= 0; rank--) {
    order.forEach((suit, label) => {
      if ((masks[suit] as number) & (1 << rank)) out += `${RANKS[rank]}${CANONICAL_SUITS[label]}`;
    });
  }
  return out;
}

/**
 * Suit-isomorphic key. Without a board: the hand, rank descending, e.g. "AsAhKsQh". With a board,
 * board suits are fixed first and the board is appended: "AsKsJhTh|Qs7h2d" (flop, then turn and
 * river cards in dealt order).
 */
export function canonicalHand(hand: Hand, board: Board = []): HandKey {
  const n = board.length;
  assert(n === 0 || (n >= 3 && n <= 5), `board must have 0, 3, 4 or 5 cards, got ${n}`);
  const codes = toDistinctCodes([...board, ...hand]);
  const handMasks = suitMasks(codes.subarray(n));
  if (n === 0) return spell(handMasks, suitOrder([handMasks]));
  // Streets are separate groups so a suit swap can never exchange a flop card with a later one.
  const dealt = codes.subarray(0, n);
  const streets = [dealt.subarray(0, 3), dealt.subarray(3, 4), dealt.subarray(4)].map(suitMasks);
  const order = suitOrder([...streets, handMasks]);
  return `${spell(handMasks, order)}|${streets.map((masks) => spell(masks, order)).join('')}`;
}

export interface PreflopClass {
  readonly key: HandKey;
  /** The member of the class spelled by the key. */
  readonly representative: Hand;
  readonly combos: number;
}

let classes: readonly PreflopClass[] | null = null;

/* Equals canonicalHand's grouping, as a number: 270,725 string keys would be needlessly slow. */
function classId(masks: Float64Array): number {
  masks.sort();
  return (
    (masks[3] as number) * 2 ** 39 +
    (masks[2] as number) * 2 ** 26 +
    (masks[1] as number) * 2 ** 13 +
    (masks[0] as number)
  );
}

function buildPreflopClasses(): readonly PreflopClass[] {
  const found = new Map<number, { key: HandKey; representative: Hand; combos: number }>();
  const masks = new Float64Array(4);
  const deck = Array.from({ length: 52 }, (_, code) => code);
  for (const combo of iterCombinations(deck, 4)) {
    masks.fill(0);
    for (const code of combo) masks[code & 3] = (masks[code & 3] as number) + (1 << (code >> 2));
    const bySuit = Array.from(masks);
    const id = classId(masks);
    const known = found.get(id);
    if (known) {
      known.combos++;
    } else {
      const key = spell(bySuit, suitOrder([bySuit]));
      found.set(id, { key, representative: parseHand(key), combos: 1 });
    }
  }
  return Object.freeze([...found.values()]);
}

/** All 16,432 suit-isomorphic preflop classes. Built on first use (run it in a worker). */
export function preflopClasses(): readonly PreflopClass[] {
  classes ??= buildPreflopClasses();
  return classes;
}
