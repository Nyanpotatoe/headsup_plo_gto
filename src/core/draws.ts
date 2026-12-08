import type { BoardAnalysis } from './boardAnalysis';
import { RANK_COUNT, hasBackdoorStraight, omahaStraightHigh } from './straights';
import type { DrawTag } from './types';

/* Outs of 5..8 are all two-ended or double-gutshot shapes, some outs sitting in the hand. */
const WRAP_OUTS = 9;
const OPEN_ENDER_OUTS = 5;

export interface HandShape {
  readonly rankMask: number;
  readonly codes: ArrayLike<number>;
}

function flushDraws(hand: HandShape, board: BoardAnalysis, isFlop: boolean): DrawTag[] {
  let nut = false;
  let plain = false;
  let backdoor = false;
  for (let suit = 0; suit < 4; suit++) {
    let held = 0;
    let count = 0;
    for (let i = 0; i < 4; i++) {
      const code = hand.codes[i] as number;
      if ((code & 3) !== suit) continue;
      held |= 1 << (code >> 2);
      count++;
    }
    if (count < 2) continue;
    const onBoard = board.suitCounts[suit] as number;
    if (isFlop && onBoard === 1) backdoor = true;
    if (onBoard !== 2) continue;
    let top = RANK_COUNT - 1;
    while ((board.suitRankMasks[suit] as number) & (1 << top)) top--;
    if (held & (1 << top)) nut = true;
    else plain = true;
  }
  const tags: DrawTag[] = [];
  if (nut) tags.push('nut-flush-draw');
  if (plain) tags.push('flush-draw');
  if (backdoor) tags.push('backdoor-flush-draw');
  return tags;
}

/** Unseen cards that would give the hand a straight better than any it has now. */
function straightOuts(hand: HandShape, board: BoardAnalysis, current: number): number {
  let outs = 0;
  for (let rank = 0; rank < RANK_COUNT; rank++) {
    const bit = 1 << rank;
    if (board.rankMask & bit) continue;
    if (omahaStraightHigh(hand.rankMask, board.rankMask | bit) <= current) continue;
    outs += 4;
    for (let i = 0; i < 4; i++) if ((hand.codes[i] as number) >> 2 === rank) outs--;
  }
  return outs;
}

function straightDraws(hand: HandShape, board: BoardAnalysis, isFlop: boolean): DrawTag[] {
  const current = omahaStraightHigh(hand.rankMask, board.rankMask);
  const outs = straightOuts(hand, board, current);
  if (outs >= WRAP_OUTS) return ['wrap'];
  if (outs >= OPEN_ENDER_OUTS) return ['open-ender'];
  if (outs > 0) return ['gutshot'];
  const backdoor = isFlop && current === 0 && hasBackdoorStraight(hand.rankMask, board.rankMask);
  return backdoor ? ['backdoor-straight-draw'] : [];
}

/**
 * Draws on a flop or turn, in DrawTag declaration order. `beatsStraight` drops straight draws for
 * hands that already hold a flush or better.
 */
export function findDraws(
  hand: HandShape,
  board: BoardAnalysis,
  boardLength: number,
  beatsStraight: boolean,
): DrawTag[] {
  if (boardLength >= 5) return [];
  const isFlop = boardLength === 3;
  const flush = flushDraws(hand, board, isFlop);
  return beatsStraight ? flush : [...flush, ...straightDraws(hand, board, isFlop)];
}
