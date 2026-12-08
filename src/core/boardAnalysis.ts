import { bestWithHolePair, createOmahaBoard, loadBoard, type OmahaBoard } from './omahaBoard';
import { RANK_COUNT } from './straights';

/* Everything about a board that is the same for every hand, so it is computed once per board. */

interface HoleValue {
  readonly a: number;
  readonly b: number;
  readonly value: number;
}

export interface BoardAnalysis {
  readonly prepared: OmahaBoard;
  readonly rankMask: number;
  readonly rankCounts: readonly number[];
  readonly suitCounts: readonly number[];
  readonly suitRankMasks: readonly number[];
  /** Every two-card holding off this board, strongest first. */
  readonly holes: readonly HoleValue[];
}

const CACHE_SIZE = 64;
const cache = new Map<number, BoardAnalysis>();

function build(codes: ArrayLike<number>): BoardAnalysis {
  const prepared = createOmahaBoard();
  loadBoard(prepared, codes);
  const rankCounts = new Array<number>(RANK_COUNT).fill(0);
  const suitCounts = [0, 0, 0, 0];
  const suitRankMasks = [0, 0, 0, 0];
  const onBoard = new Set<number>();
  let rankMask = 0;
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i] as number;
    const rank = code >> 2;
    const suit = code & 3;
    onBoard.add(code);
    rankMask |= 1 << rank;
    rankCounts[rank] = (rankCounts[rank] as number) + 1;
    suitCounts[suit] = (suitCounts[suit] as number) + 1;
    suitRankMasks[suit] = (suitRankMasks[suit] as number) | (1 << rank);
  }
  const holes: HoleValue[] = [];
  for (let a = 0; a < 51; a++) {
    if (onBoard.has(a)) continue;
    for (let b = a + 1; b < 52; b++) {
      if (!onBoard.has(b)) holes.push({ a, b, value: bestWithHolePair(prepared, a, b) });
    }
  }
  holes.sort((x, y) => y.value - x.value);
  return { prepared, rankMask, rankCounts, suitCounts, suitRankMasks, holes };
}

/** Least-recently-used cache over boards, treated as card sets. */
export function analyzeBoard(codes: ArrayLike<number>): BoardAnalysis {
  let id = 0;
  for (let i = 0; i < codes.length; i++) id += 2 ** (codes[i] as number);
  const analysis = cache.get(id) ?? build(codes);
  cache.delete(id);
  cache.set(id, analysis);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as number);
  return analysis;
}

/** The strongest value an opponent can still make: holdings using the hero's cards are impossible. */
export function bestOpponentValue(board: BoardAnalysis, heroCodes: ArrayLike<number>): number {
  const blocked = (code: number) =>
    code === heroCodes[0] ||
    code === heroCodes[1] ||
    code === heroCodes[2] ||
    code === heroCodes[3];
  return board.holes.find((hole) => !blocked(hole.a) && !blocked(hole.b))?.value ?? 0;
}
