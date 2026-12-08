/*
 * Straights as 13-bit rank masks: bit 0 = deuce .. bit 12 = ace. "High" is the rank value 5..14.
 */

export const RANK_COUNT = 13;
export const MASK_COUNT = 1 << RANK_COUNT;

const WHEEL_MASK = (1 << 12) | 0b1111;

/** The ten 5-rank windows, highest first. */
export const STRAIGHT_WINDOWS: readonly { readonly mask: number; readonly high: number }[] = [
  ...Array.from({ length: 9 }, (_, i) => ({ mask: 0b11111 << (8 - i), high: 14 - i })),
  { mask: WHEEL_MASK, high: 5 },
];

export function bitCount(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
}

/** High rank of the best straight contained in the mask, or 0. */
export function straightHigh(rankMask: number): number {
  for (const window of STRAIGHT_WINDOWS) {
    if ((rankMask & window.mask) === window.mask) return window.high;
  }
  return 0;
}

/**
 * High rank of the best straight made with exactly 2 hole cards and 3 board cards, or 0. A window
 * works when the board misses at most two of its ranks, the hand supplies every missing one, and
 * the hand has two ranks inside the window.
 */
export function omahaStraightHigh(handRanks: number, boardRanks: number): number {
  for (const window of STRAIGHT_WINDOWS) {
    const missing = window.mask & ~boardRanks;
    if ((missing & ~handRanks) !== 0 || bitCount(missing) > 2) continue;
    if (bitCount(handRanks & window.mask) >= 2) return window.high;
  }
  return 0;
}

/** Whether two more board cards could give a straight that uses 2 hole cards and 1 current one. */
export function hasBackdoorStraight(handRanks: number, boardRanks: number): boolean {
  return STRAIGHT_WINDOWS.some(
    ({ mask }) =>
      bitCount(handRanks & mask) >= 2 &&
      (boardRanks & mask) !== 0 &&
      bitCount((handRanks | boardRanks) & mask) >= 3,
  );
}
