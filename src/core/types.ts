export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Suit = 'c' | 'd' | 'h' | 's';
export type Card = `${Rank}${Suit}`;
export type Hand = readonly [Card, Card, Card, Card];
export type Board = readonly Card[]; // length 0 | 3 | 4 | 5
export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export type Player = 'SB' | 'BB';

/** Canonical, suit-isomorphic key for a hand (optionally relative to a board). */
export type HandKey = string;

export type MadeHandClass =
  | 'straight-flush' | 'quads' | 'full-house' | 'flush' | 'straight'
  | 'set' | 'trips' | 'two-pair' | 'overpair' | 'top-pair' | 'middle-pair'
  | 'bottom-pair' | 'underpair' | 'ace-high' | 'no-made-hand';

export type DrawTag =
  | 'nut-flush-draw' | 'flush-draw' | 'backdoor-flush-draw'
  | 'wrap' | 'open-ender' | 'gutshot' | 'backdoor-straight-draw';

export type PreflopTag =
  | 'AAxx' | 'KKxx' | 'QQxx' | 'pair' | 'two-pair'
  | 'double-suited' | 'single-suited' | 'three-suited' | 'rainbow' | 'monotone'
  | 'rundown' | 'broadway' | 'ace-suited' | 'dangler' | 'trips';

export interface PostflopCategory {
  made: MadeHandClass;
  isNuts: boolean;           // holds the current nuts
  draws: readonly DrawTag[];
}

export interface EquityResult { win: number; tie: number; equity: number; samples: number }

export interface WeightedHand { hand: Hand; weight: number }

/**
 * 13×13 matrix cell keyed on the two highest cards (hand sorted by rank desc).
 * 'AA' = pair (diagonal), 'AKs' = top two share a suit (upper), 'AKo' = they don't (lower).
 */
export type MatrixCell = string;

/**
 * Whole-hand suit pattern, with the same meaning as the PreflopTag of the same name:
 * The patterns never overlap: 'single-suited' is exactly two cards of one suit (other two differ),
 * 'three-suited' exactly three (Qh7h6h3c), 'monotone' all four (Qh7h6h5h).
 */
export type SuitPattern =
  | 'double-suited' | 'single-suited' | 'three-suited' | 'rainbow' | 'monotone';

/** GTO Wizard-style narrowing: matrix cell → 3rd/4th card ranks → suits per position. */
export interface MatrixSelection {
  cell: MatrixCell | null;
  /** Ranks of cards 3 and 4, high first, e.g. 'QJ', '77'. null = any. */
  low: string | null;
  /** Suit per sorted card position 1..4; null = any. Length 4. */
  suits: readonly (Suit | null)[];
  /** Matches every hand with this suit pattern; combines with `suits`. null/absent = any. */
  pattern?: SuitPattern | null;
  /** Suited and offsuit halves are one group: `cell` 'AKs' or 'AKo' matches both. */
  merged?: boolean;
}
