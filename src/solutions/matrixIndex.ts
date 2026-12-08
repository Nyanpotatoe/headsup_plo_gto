/*
 * Per-combo lookups so matrix bucketing doesn't sort and allocate 270k times per request. Every
 * answer still comes from the core matrix helpers, asked once per group of combos that must agree.
 */
import { MATRIX_CELLS, lowPairOf, matchesMatrixSelection, matrixCellOf } from '@/core';
import type { MatrixSelection } from '@/core';
import { COMBO_COUNT, comboCodes, handOfCombo } from './combos';
import { buildClassMap } from './isomorphism';
import type { ClassMap } from './isomorphism';

interface CellIndex {
  /** Index into MATRIX_CELLS per combo. */
  cell: Uint8Array;
  /** Index into `lows` per combo. */
  low: Uint8Array;
  lows: readonly string[];
}

let preflop: ClassMap | null = null;
let cells: CellIndex | null = null;

export function preflopClassMap(): ClassMap {
  preflop ??= buildClassMap([]);
  return preflop;
}

/** Cell and low pair ignore which suits are which, so one answer covers a whole preflop class. */
export function cellIndex(): CellIndex {
  if (cells) return cells;
  const { classOf, reps } = preflopClassMap();
  const lows: string[] = [];
  const cellOfClass = new Uint8Array(reps.length);
  const lowOfClass = new Uint8Array(reps.length);
  reps.forEach((rep, cls) => {
    const hand = handOfCombo(rep);
    const low = lowPairOf(hand);
    if (!lows.includes(low)) lows.push(low);
    cellOfClass[cls] = MATRIX_CELLS.indexOf(matrixCellOf(hand));
    lowOfClass[cls] = lows.indexOf(low);
  });
  const cell = new Uint8Array(COMBO_COUNT);
  const low = new Uint8Array(COMBO_COUNT);
  for (let id = 0; id < COMBO_COUNT; id++) {
    const cls = classOf[id] as number;
    cell[id] = cellOfClass[cls] as number;
    low[id] = lowOfClass[cls] as number;
  }
  cells = { cell, low, lows };
  return cells;
}

let signatures: Uint16Array | null = null;

/** Everything suit matching depends on: which neighbouring ranks tie, and the suit in each slot. */
function suitSignatures(): Uint16Array {
  if (signatures) return signatures;
  const codes = comboCodes();
  const table = new Uint16Array(COMBO_COUNT);
  for (let id = 0; id < COMBO_COUNT; id++) {
    let signature = 0;
    for (let i = 0; i < 4; i++) {
      const code = codes[id * 4 + i] as number;
      signature |= (code & 3) << (i * 2);
      if (i < 3 && code >> 2 === (codes[id * 4 + i + 1] as number) >> 2) signature |= 1 << (8 + i);
    }
    table[id] = signature;
  }
  signatures = table;
  return table;
}

const ANY_SUITS = [null, null, null, null] as const;

/** Asks `test` once per key. */
function memoized(size: number, test: (id: number) => boolean) {
  /** 0 unknown, 1 matches, 2 doesn't. */
  const memo = new Uint8Array(size);
  return (key: number, id: number): boolean => {
    memo[key] ||= test(id) ? 1 : 2;
    return memo[key] === 1;
  };
}

/**
 * `matchesMatrixSelection` by combo id. The selection is first tried without its suit constraints,
 * which every suit relabelling answers alike, so once per preflop class. Combos that pass differ,
 * as far as the full selection can tell, only by their suit signature.
 */
export function createMatrixMatcher(selection: MatrixSelection): (id: number) => boolean {
  const matches = (wanted: MatrixSelection) => (id: number) =>
    matchesMatrixSelection(handOfCombo(id), wanted);
  const { classOf, reps } = preflopClassMap();

  const anyRank = selection.cell === null && selection.low === null;
  const ranksOnly: MatrixSelection = { ...selection, suits: ANY_SUITS, pattern: null };
  const ranks = anyRank ? null : memoized(reps.length, matches(ranksOnly));

  const anySuit = selection.suits.every((s) => s === null) && !selection.pattern;
  const signatureOf = anySuit ? null : suitSignatures();
  const suits = memoized(1 << 11, matches(selection));

  return (id) => {
    if (ranks && !ranks(classOf[id] as number, id)) return false;
    return !signatureOf || suits(signatureOf[id] as number, id);
  };
}
