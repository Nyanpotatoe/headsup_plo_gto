import {
  lowPairOptions,
  matchesMatrixSelection,
  type Card,
  type Hand,
  type MatrixCell,
  type MatrixSelection,
  type Rank,
  type Suit,
  type SuitPattern,
} from '@/core';
import { SUIT_ORDER } from './cardDisplay';

export type Suits = readonly (Suit | null)[];
export type SuitPreset = 'any' | SuitPattern;

export const ANY_SUITS: Suits = Object.freeze([null, null, null, null]);

const ALL_ASSIGNMENTS: readonly (readonly Suit[])[] = SUIT_ORDER.flatMap((a) =>
  SUIT_ORDER.flatMap((b) => SUIT_ORDER.flatMap((c) => SUIT_ORDER.map((d) => [a, b, c, d]))),
);

/** Distinct ranks: the stand-in when no cell fixes them, leaving only the pattern to satisfy. */
const FREE_RANKS = 'AKQJ';

/** One low pair per distinct rank-repetition shape: legality of suits depends on nothing else. */
function lowShapes(cell: MatrixCell, low: string | null): string[] {
  const shapes = new Map<string, string>();
  const offered = lowPairOptions(cell);
  const pairs = low === null ? offered : offered.filter((pair) => pair === low);
  for (const pair of pairs) {
    const ranks = `${cell.slice(0, 2)}${pair}`;
    const shape = [...ranks].map((rank) => ranks.indexOf(rank)).join('');
    if (!shapes.has(shape)) shapes.set(shape, pair);
  }
  return [...shapes.values()];
}

function makeHand(ranks: string, suits: readonly Suit[]): Hand | null {
  const cards = suits.map((suit, i): Card => `${ranks[i] as Rank}${suit}`);
  return new Set(cards).size === 4 ? (cards as unknown as Hand) : null;
}

/** Whether at least one combo satisfies the whole selection. */
export function selectionPossible(selection: MatrixSelection): boolean {
  const { cell, low, suits } = selection;
  const candidates = ALL_ASSIGNMENTS.filter((full) =>
    full.every((suit, i) => (suits[i] ?? suit) === suit),
  );
  const rankSets =
    cell === null ? [FREE_RANKS] : lowShapes(cell, low).map((pair) => `${cell.slice(0, 2)}${pair}`);
  // Without a cell the stand-in ranks must not be narrowed by `low`.
  const probe = cell === null ? { ...selection, low: null } : selection;
  return rankSets.some((ranks) =>
    candidates.some((full) => {
      const hand = makeHand(ranks, full);
      // Positions are only suggestions to the matcher: it re-sorts and refits equal ranks.
      return hand !== null && matchesMatrixSelection(hand, { ...probe, suits: full });
    }),
  );
}

export function withSuit(suits: Suits, position: number, suit: Suit | null): (Suit | null)[] {
  return [0, 1, 2, 3].map((i) => (i === position ? suit : (suits[i] ?? null)));
}

/** Per card position, the suits that no combo can have given the rest of the selection. */
export function impossibleSuits(selection: MatrixSelection): Suit[][] {
  return [0, 1, 2, 3].map((position) =>
    SUIT_ORDER.filter(
      (suit) =>
        !selectionPossible({ ...selection, suits: withSuit(selection.suits, position, suit) }),
    ),
  );
}

/** What a pattern button produces: the pattern replaces any per-position suits. */
export function applyPreset(selection: MatrixSelection, preset: SuitPreset): MatrixSelection {
  return { ...selection, suits: ANY_SUITS, pattern: preset === 'any' ? null : preset };
}

/**
 * Drops whatever a change of cell, low pair or merge setting has made unsatisfiable, innermost
 * first: per-position suits, then the pattern, then the low pair. Valid selections pass unchanged.
 */
export function sanitizeSelection(selection: MatrixSelection): MatrixSelection {
  if (selectionPossible(selection)) return selection;
  const withoutSuits = { ...selection, suits: ANY_SUITS };
  if (selectionPossible(withoutSuits)) return withoutSuits;
  const withoutPattern = { ...withoutSuits, pattern: null };
  if (selectionPossible(withoutPattern)) return withoutPattern;
  return { ...withoutPattern, low: null };
}
