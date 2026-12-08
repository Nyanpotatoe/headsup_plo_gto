import type { BoardAnalysis } from './boardAnalysis';
import { CATEGORY_SHIFT, Category } from './handValue';
import type { MadeHandClass } from './types';

const ACE = 12;

/** Rank index of the most significant rank in a value: the pair, the trips, and so on. */
const leadRank = (value: number): number => ((value >> 16) & 0xf) - 2;

/** Used when the hand adds nothing: no pair at all, or only one already sitting on the board. */
function unpaired(handRanks: number): MadeHandClass {
  return handRanks & (1 << ACE) ? 'ace-high' : 'no-made-hand';
}

function tripsClass(rank: number, handRanks: number, board: BoardAnalysis): MadeHandClass {
  const onBoard = board.rankCounts[rank] as number;
  if (onBoard === 1) return 'set';
  return onBoard === 2 ? 'trips' : unpaired(handRanks);
}

function pairClass(rank: number, handRanks: number, board: BoardAnalysis): MadeHandClass {
  const onBoard = board.rankCounts[rank] as number;
  if (onBoard >= 2) return unpaired(handRanks);
  const aboveBoard = board.rankMask < 1 << rank;
  if (onBoard === 0) return aboveBoard ? 'overpair' : 'underpair';
  if (board.rankMask < 2 << rank) return 'top-pair';
  const lowest = board.rankMask & -board.rankMask;
  return lowest === 1 << rank ? 'bottom-pair' : 'middle-pair';
}

/** Names the best Omaha value, describing pairs and trips relative to the board. */
export function madeHandClass(
  value: number,
  handRanks: number,
  board: BoardAnalysis,
): MadeHandClass {
  switch (value >> CATEGORY_SHIFT) {
    case Category.StraightFlush:
      return 'straight-flush';
    case Category.Quads:
      return 'quads';
    case Category.FullHouse:
      return 'full-house';
    case Category.Flush:
      return 'flush';
    case Category.Straight:
      return 'straight';
    case Category.Trips:
      return tripsClass(leadRank(value), handRanks, board);
    case Category.TwoPair:
      return 'two-pair';
    case Category.Pair:
      return pairClass(leadRank(value), handRanks, board);
    default:
      return unpaired(handRanks);
  }
}
