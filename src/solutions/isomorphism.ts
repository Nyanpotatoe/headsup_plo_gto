/*
 * Groups the combos that play identically on a board: those that differ only by a relabelling of
 * suits which leaves every dealt street unchanged. Models are evaluated once per group.
 */
import type { Board, Card } from '@/core';
import { COMBO_COUNT, codeOfCard, comboCodes, comboOfCodes } from './combos';

export interface ClassMap {
  /** Class index per combo id; -1 for combos that collide with the board. */
  classOf: Int32Array;
  /** One combo id per class. */
  reps: Int32Array;
}

const permutations = (xs: readonly number[]): number[][] =>
  xs.length <= 1
    ? [[...xs]]
    : xs.flatMap((x) => permutations(xs.filter((y) => y !== x)).map((rest) => [x, ...rest]));

const SUIT_PERMS = permutations([0, 1, 2, 3]);

/** The flop is an unordered set; the turn and river each matter on their own. */
const streetsOf = (board: Board): Card[][] =>
  [board.slice(0, 3), board.slice(3, 4), board.slice(4, 5)].filter((s) => s.length > 0);

export const boardKey = (board: Board): string =>
  streetsOf(board)
    .map((street) => [...street].sort().join(''))
    .join('.');

/** Card-code maps for each suit permutation that preserves the board. */
function symmetries(board: Board): Uint8Array[] {
  const streets = streetsOf(board).map((s) => s.map(codeOfCard));
  return SUIT_PERMS.map((perm) =>
    Uint8Array.from({ length: 52 }, (_, code) => (code & ~3) | (perm[code & 3] as number)),
  ).filter((map) => streets.every((s) => s.every((code) => s.includes(map[code] as number))));
}

export function buildClassMap(board: Board): ClassMap {
  const codes = comboCodes();
  const dead = new Uint8Array(52);
  for (const card of board) dead[codeOfCard(card)] = 1;
  const maps = symmetries(board);
  const classOf = new Int32Array(COMBO_COUNT).fill(-1);
  const reps = new Int32Array(COMBO_COUNT);
  let count = 0;
  // Highest ids first, so representatives (and hand keys) favour high cards and spades.
  for (let id = COMBO_COUNT - 1; id >= 0; id--) {
    if (classOf[id] !== -1) continue;
    const o = id * 4;
    const a = codes[o] as number;
    const b = codes[o + 1] as number;
    const c = codes[o + 2] as number;
    const d = codes[o + 3] as number;
    if (dead[a] || dead[b] || dead[c] || dead[d]) continue;
    if (maps.length === 1) classOf[id] = count;
    else {
      for (const m of maps) {
        const image = comboOfCodes(m[a] as number, m[b] as number, m[c] as number, m[d] as number);
        classOf[image] = count;
      }
    }
    reps[count++] = id;
  }
  return { classOf, reps: reps.slice(0, count) };
}
