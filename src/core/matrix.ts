import { RANKS, SUITS, sortByRankDesc } from './cards';
import type { Card, Hand, MatrixCell, MatrixSelection, Rank, Suit, SuitPattern } from './types';

const RANKS_DESC: readonly Rank[] = [...RANKS].reverse();

/** All 169 cells, row-major from A: suited above the diagonal, offsuit below. */
export const MATRIX_CELLS: readonly MatrixCell[] = RANKS_DESC.flatMap((rowRank, row) =>
  RANKS_DESC.map((colRank, col) => {
    if (row === col) return `${rowRank}${colRank}`;
    return row < col ? `${rowRank}${colRank}s` : `${colRank}${rowRank}o`;
  }),
);

export const EMPTY_SELECTION: MatrixSelection = Object.freeze({
  cell: null,
  low: null,
  suits: Object.freeze([null, null, null, null]),
});

/*
 * Every combo belongs to exactly one cell, so cell totals add up to the range. When the second
 * rank is duplicated (A♠ K♥ K♠ x) the top two could be read as suited or offsuit; suited wins.
 */
function cellOfSorted(sorted: readonly Card[]): MatrixCell {
  const [first, second] = sorted as unknown as Hand;
  if (first[0] === second[0]) return `${first[0]}${second[0]}`;
  const suited = sorted.some((c) => c[0] === second[0] && c[1] === first[1]);
  return `${first[0]}${second[0]}${suited ? 's' : 'o'}`;
}

function lowPairOfSorted(sorted: readonly Card[]): string {
  const [, , third, fourth] = sorted as unknown as Hand;
  return `${third[0]}${fourth[0]}`;
}

export function matrixCellOf(hand: Hand): MatrixCell {
  return cellOfSorted(sortByRankDesc(hand));
}

/** Ranks of cards 3 and 4 after sorting by rank, high first. */
export function lowPairOf(hand: Hand): string {
  return lowPairOfSorted(sortByRankDesc(hand));
}

/** Every 3rd/4th card rank pair possible under the cell's top two, highest first. */
export function lowPairOptions(cell: MatrixCell): string[] {
  const ceiling = RANKS_DESC.indexOf(cell[1] as Rank);
  if (ceiling < 0) return [];
  const ranks = RANKS_DESC.slice(ceiling);
  return ranks.flatMap((high, i) => ranks.slice(i).map((low) => `${high}${low}`));
}

/**
 * Whether some ordering of equal-rank cards puts the requested suit in every position, while
 * keeping the top two consistent with the hand's cell.
 */
function suitsFit(
  sorted: readonly Card[],
  suits: readonly (Suit | null)[],
  mustBeSuited: boolean,
): boolean {
  const order: Card[] = [];
  const used = [false, false, false, false];

  const place = (pos: number): boolean => {
    const slot = sorted[pos];
    if (slot === undefined) return true;
    return sorted.some((card, i) => {
      if (used[i] || card[0] !== slot[0]) return false;
      const wanted = suits[pos] ?? null;
      if (wanted !== null && card[1] !== wanted) return false;
      if (pos === 1 && mustBeSuited && card[1] !== order[0]?.[1]) return false;
      used[i] = true;
      order[pos] = card;
      const fits = place(pos + 1);
      used[i] = false;
      return fits;
    });
  };

  return place(0);
}

/* Hand-rolled rather than `categorizePreflop`: this runs once per combo over the whole range. */
function hasSuitPattern(hand: Hand, pattern: SuitPattern): boolean {
  let distinct = 0;
  let largest = 0;
  for (const suit of SUITS) {
    let count = 0;
    for (const card of hand) if (card[1] === suit) count++;
    if (count > 0) distinct++;
    if (count > largest) largest = count;
  }
  if (pattern === 'rainbow') return distinct === 4;
  if (pattern === 'monotone') return distinct === 1;
  if (pattern === 'three-suited') return largest === 3;
  if (pattern === 'double-suited') return distinct === 2 && largest === 2;
  return distinct === 3;
}

export function matchesMatrixSelection(hand: Hand, sel: MatrixSelection): boolean {
  if (sel.pattern && !hasSuitPattern(hand, sel.pattern)) return false;
  const sorted = sortByRankDesc(hand);
  if (sel.low !== null && lowPairOfSorted(sorted) !== sel.low) return false;
  const cell = cellOfSorted(sorted);
  const merged = sel.merged === true;
  // The first two characters are the top ranks; only the s/o suffix differs between halves.
  const inCell = merged ? cell.slice(0, 2) === sel.cell?.slice(0, 2) : cell === sel.cell;
  if (sel.cell !== null && !inCell) return false;
  if (sel.suits.every((suit) => suit === null)) return true;
  return suitsFit(sorted, sel.suits, !merged && cell.endsWith('s'));
}
