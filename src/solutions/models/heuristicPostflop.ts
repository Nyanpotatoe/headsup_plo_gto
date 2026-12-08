/*
 * Postflop equity, board texture and blockers.
 *
 * Constants:
 *  STRENGTH_AT, CURVES  equity by `features.strength`, per street. Early streets are compressed
 *                       (little is decided), the river is nearly all or nothing.
 *  FLUSH_*, STRAIGHT_*, PAIRED_*  share of equity a non-nut made hand keeps on a board where a
 *                       better class is possible.
 *  OUTS                 effective outs per draw tag; a non-nut flush draw counts for less.
 *  STRAIGHT_OVERLAP     outs shared by a flush draw and a two-ended or wrap straight draw.
 *  PER_OUT, DRAW_CAP    draw equity per effective out and its ceiling, for the flop and the turn.
 *  BACKDOOR_EQUITY      added per backdoor draw on the flop.
 *  DRAW_SIDE_VALUE      share of the weaker of made and draw equity added on top of the stronger.
 */
import { RANKS, SUITS } from '@/core';
import type { Board, DrawTag, Hand, MadeHandClass, Rank, Street, Suit } from '@/core';
import { assert } from '@/lib';
import { clamp, interpolate } from './heuristicMath';
import type { HandFeatures } from './types';

export type PostflopStreet = Exclude<Street, 'preflop'>;

const STRENGTH_AT: readonly number[] = [
  0, 0.07, 0.2, 0.36, 0.44, 0.54, 0.66, 0.74, 0.78, 0.84, 0.92, 0.97, 1,
];
const CURVES: Readonly<Record<PostflopStreet, readonly number[]>> = {
  flop: [0.18, 0.23, 0.33, 0.47, 0.51, 0.6, 0.7, 0.78, 0.79, 0.82, 0.9, 0.93, 0.96],
  turn: [0.1, 0.15, 0.24, 0.38, 0.44, 0.55, 0.68, 0.77, 0.79, 0.83, 0.92, 0.95, 0.98],
  river: [0.02, 0.03, 0.14, 0.37, 0.44, 0.54, 0.67, 0.76, 0.79, 0.85, 0.93, 0.98, 0.99],
};

const FLUSH_BOARD_KEEPS = 0.78;
const STRAIGHT_BOARD_KEEPS = 0.9;
const PAIRED_BOARD_KEEPS = 0.86;

const MADE_ORDER: readonly MadeHandClass[] = [
  'no-made-hand',
  'ace-high',
  'underpair',
  'bottom-pair',
  'middle-pair',
  'top-pair',
  'overpair',
  'two-pair',
  'trips',
  'set',
  'straight',
  'flush',
  'full-house',
  'quads',
  'straight-flush',
];
const rankOfClass = (made: MadeHandClass): number => MADE_ORDER.indexOf(made);
const TWO_PAIR = rankOfClass('two-pair');
const STRAIGHT = rankOfClass('straight');
const FLUSH = rankOfClass('flush');

const OUTS: Readonly<Record<DrawTag, number>> = {
  'nut-flush-draw': 9,
  'flush-draw': 6.5,
  wrap: 13,
  'open-ender': 8,
  gutshot: 4,
  'backdoor-flush-draw': 0,
  'backdoor-straight-draw': 0,
};
const STRAIGHT_OVERLAP = 2;
const PER_OUT = { flop: 0.035, turn: 0.02 } as const;
const DRAW_CAP = { flop: 0.54, turn: 0.4 } as const;
const BACKDOOR_EQUITY = 0.02;
const DRAW_SIDE_VALUE = 0.12;
/** Draw equity from which a hand that is not yet two pair plays as a draw. */
const REAL_DRAW = { flop: 0.25, turn: 0.15 } as const;

export interface BoardTexture {
  /** Suit with three or more cards on the board. */
  flushSuit: Suit | null;
  /** The highest rank of `flushSuit` not on the board: holding it blocks the nut flush. */
  flushBlocker: Rank | null;
  /** Top board rank when the board is paired or better: holding it blocks full houses. */
  pairBlocker: Rank | null;
  straightPossible: boolean;
  /** 0..1: how much the board lets hands catch up, which costs a bettor fold equity. */
  wetness: number;
}

/** Three board ranks inside some five-rank window, the ace counting low as well. */
function hasStraightWindow(ranks: readonly number[]): boolean {
  const distinct = new Set(ranks);
  if (distinct.has(12)) distinct.add(-1);
  for (let low = -1; low <= 8; low++) {
    let inside = 0;
    for (const rank of distinct) if (rank >= low && rank <= low + 4) inside++;
    if (inside >= 3) return true;
  }
  return false;
}

export function boardTexture(board: Board): BoardTexture {
  assert(board.length >= 3, 'a board texture needs at least a flop');
  const ranks = board.map((c) => RANKS.indexOf(c[0] as Rank));
  const suited = SUITS.map((suit) => board.filter((c) => c[1] === suit).length);
  const most = Math.max(...suited);
  const flushSuit = most >= 3 ? (SUITS[suited.indexOf(most)] as Suit) : null;
  let flushBlocker: Rank | null = null;
  if (flushSuit) {
    flushBlocker = [...RANKS].reverse().find((r) => !board.includes(`${r}${flushSuit}`)) ?? null;
  }
  const paired = new Set(ranks).size < ranks.length;
  const straightPossible = hasStraightWindow(ranks);
  const flushWet = flushSuit ? 0.5 : most === 2 && board.length < 5 ? 0.3 : 0;
  const wetness = clamp(flushWet + (straightPossible ? 0.4 : 0) + (paired ? -0.1 : 0.1), 0, 1);
  const pairBlocker = paired ? (RANKS[Math.max(...ranks)] as Rank) : null;
  return { flushSuit, flushBlocker, pairBlocker, straightPossible, wetness };
}

function madeEquity(features: HandFeatures, texture: BoardTexture, street: PostflopStreet): number {
  const equity = interpolate(STRENGTH_AT, CURVES[street], features.strength);
  const { postflop } = features;
  assert(postflop, 'postflop equity needs a postflop category');
  if (postflop.isNuts) return equity;
  const made = rankOfClass(postflop.made);
  let keeps = 1;
  if (texture.flushSuit && made < FLUSH) keeps *= FLUSH_BOARD_KEEPS;
  if (texture.straightPossible && made < STRAIGHT) keeps *= STRAIGHT_BOARD_KEEPS;
  if (texture.pairBlocker && (made === STRAIGHT || made === FLUSH)) keeps *= PAIRED_BOARD_KEEPS;
  return equity * keeps;
}

function effectiveOuts(draws: readonly DrawTag[]): number {
  let outs = 0;
  let flush = false;
  let straight = false;
  for (let i = 0; i < draws.length; i++) {
    const draw = draws[i] as DrawTag;
    outs += OUTS[draw];
    if (draw === 'nut-flush-draw' || draw === 'flush-draw') flush = true;
    if (draw === 'wrap' || draw === 'open-ender') straight = true;
  }
  return flush && straight ? outs - STRAIGHT_OVERLAP : outs;
}

/** Equity, and the share of it (0..1) that comes from drawing rather than from the made hand. */
export interface EquityEstimate {
  equity: number;
  drawShare: number;
}

/** Writes into `out` so that estimating allocates nothing. */
export function postflopEquity(
  features: HandFeatures,
  texture: BoardTexture,
  street: PostflopStreet,
  out: EquityEstimate,
): EquityEstimate {
  const made = madeEquity(features, texture, street);
  out.equity = made;
  out.drawShare = 0;
  const { postflop } = features;
  if (street === 'river' || !postflop || postflop.draws.length === 0) return out;

  const { draws } = postflop;
  const drawn = Math.min(effectiveOuts(draws) * PER_OUT[street], DRAW_CAP[street]);
  let equity = Math.max(made, drawn) + DRAW_SIDE_VALUE * Math.min(made, drawn);
  if (street === 'flop') {
    if (draws.includes('backdoor-flush-draw')) equity += BACKDOOR_EQUITY;
    if (draws.includes('backdoor-straight-draw')) equity += BACKDOOR_EQUITY;
  }
  // The side value must not turn a draw into a favourite.
  out.equity = made >= drawn ? equity : Math.min(equity, DRAW_CAP[street]);
  if (drawn >= REAL_DRAW[street] && rankOfClass(postflop.made) < TWO_PAIR) {
    out.drawShare = Math.min(1, drawn / out.equity);
  }
  return out;
}

/**
 * 0..1 value of the hand as a bluff: it removes the strongest hands the opponent could continue
 * with. Only depends on suits relative to the board, so it is safe for a suit-blind model.
 */
export function blockerValue(hand: Hand, texture: BoardTexture): number {
  const { flushSuit, flushBlocker, pairBlocker } = texture;
  let suited = 0;
  let holdsNut = false;
  let holdsPairRank = false;
  for (let i = 0; i < 4; i++) {
    const card = hand[i] as string;
    if (card[1] === flushSuit) {
      suited++;
      if (card[0] === flushBlocker) holdsNut = true;
    }
    if (card[0] === pairBlocker) holdsPairRank = true;
  }
  // With two of the suit the hand has a flush: a made hand, not a blocker.
  if (holdsNut && suited === 1) return 1;
  return holdsPairRank ? 0.5 : 0;
}
