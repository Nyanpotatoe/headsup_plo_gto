import { assert } from '@/lib';
import { analyzeBoard, bestOpponentValue } from './boardAnalysis';
import { cardCode } from './codes';
import { findDraws } from './draws';
import { CATEGORY_SHIFT, Category } from './handValue';
import { madeHandClass } from './madeHand';
import { bestOmahaValue } from './omahaBoard';
import type { Board, Card, Hand, PostflopCategory } from './types';

export { categorizePreflop } from './preflopTags';

/**
 * Made hand, nut status and draws on a 3-5 card board. The first call for a board does extra work
 * (every opposing holding is ranked), so classify many hands per board off the main thread.
 */
export function categorizePostflop(hand: Hand, board: Board): PostflopCategory {
  const n = board.length;
  assert(n >= 3 && n <= 5, `postflop needs a board of 3 to 5 cards, got ${n}`);
  const boardCodes = board.map(cardCode);
  const codes = hand.map((card: Card) => cardCode(card));
  assert(new Set([...codes, ...boardCodes]).size === 4 + n, 'duplicate card in hand and board');

  const analysis = analyzeBoard(boardCodes);
  const rankMask = codes.reduce((mask, code) => mask | (1 << (code >> 2)), 0);
  const value = bestOmahaValue(analysis.prepared, codes);
  const beatsStraight = value >> CATEGORY_SHIFT > Category.Straight;
  return {
    made: madeHandClass(value, rankMask, analysis),
    isNuts: value >= bestOpponentValue(analysis, codes),
    draws: findDraws({ rankMask, codes }, analysis, n, beatsStraight),
  };
}
