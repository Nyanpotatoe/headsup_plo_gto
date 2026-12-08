import { valueFromMasks } from './handValue';

/*
 * Omaha uses exactly 3 board cards, so a board is pre-digested into its 3-card subsets and each
 * 2-card hole subset is then combined with them. Layout per triple: m1, m2, m3, suit (-1 = mixed).
 */
const STRIDE = 4;
const MAX_TRIPLES = 10;

export interface OmahaBoard {
  readonly triples: Int32Array;
  length: number;
}

export function createOmahaBoard(): OmahaBoard {
  return { triples: new Int32Array(MAX_TRIPLES * STRIDE), length: 0 };
}

/** Fills `target` from 3 to 5 board card codes without allocating. */
export function loadBoard(target: OmahaBoard, codes: ArrayLike<number>): void {
  const n = codes.length;
  const t = target.triples;
  let at = 0;
  for (let i = 0; i < n - 2; i++) {
    for (let j = i + 1; j < n - 1; j++) {
      for (let k = j + 1; k < n; k++) {
        const a = codes[i] as number;
        const b = codes[j] as number;
        const c = codes[k] as number;
        const ra = 1 << (a >> 2);
        const rb = 1 << (b >> 2);
        const rc = 1 << (c >> 2);
        const ab = ra & rb;
        t[at] = ra | rb | rc;
        t[at + 1] = ab | ((ra | rb) & rc);
        t[at + 2] = ab & rc;
        t[at + 3] = (a & 3) === (b & 3) && (a & 3) === (c & 3) ? a & 3 : -1;
        at += STRIDE;
      }
    }
  }
  target.length = at;
}

/** Best value using these two hole cards and any 3 cards of the board. */
export function bestWithHolePair(board: OmahaBoard, a: number, b: number): number {
  const ra = 1 << (a >> 2);
  const rb = 1 << (b >> 2);
  const suit = (a & 3) === (b & 3) ? a & 3 : -2;
  const t = board.triples;
  let best = 0;
  for (let at = 0; at < board.length; at += STRIDE) {
    let m1 = t[at] as number;
    let m2 = t[at + 1] as number;
    let m3 = t[at + 2] as number;
    let m4 = m3 & ra;
    m3 |= m2 & ra;
    m2 |= m1 & ra;
    m1 |= ra;
    m4 |= m3 & rb;
    m3 |= m2 & rb;
    m2 |= m1 & rb;
    m1 |= rb;
    const value = valueFromMasks(m1, m2, m3, m4, suit === t[at + 3]);
    if (value > best) best = value;
  }
  return best;
}

/** Best value over the 6 two-card subsets of a 4-card hand. */
export function bestOmahaValue(board: OmahaBoard, hand: ArrayLike<number>): number {
  const a = hand[0] as number;
  const b = hand[1] as number;
  const c = hand[2] as number;
  const d = hand[3] as number;
  return Math.max(
    bestWithHolePair(board, a, b),
    bestWithHolePair(board, a, c),
    bestWithHolePair(board, a, d),
    bestWithHolePair(board, b, c),
    bestWithHolePair(board, b, d),
    bestWithHolePair(board, c, d),
  );
}
