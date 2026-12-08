import { MASK_COUNT, RANK_COUNT, straightHigh } from './straights';

/*
 * A 5-card value is category << 20 | five 4-bit rank values (2..14), most significant first, in
 * order of importance (e.g. pair rank before kickers). Larger is better; equal hands are equal.
 */
export const CATEGORY_SHIFT = 20;

export const enum Category {
  HighCard = 0,
  Pair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

/** The highest five ranks of every rank mask, packed left-aligned into 20 bits. */
const PACKED = new Int32Array(MASK_COUNT);
/** Value of five distinct ranks, unsuited and suited. */
const UNSUITED = new Int32Array(MASK_COUNT);
const SUITED = new Int32Array(MASK_COUNT);

for (let mask = 0; mask < MASK_COUNT; mask++) {
  let packed = 0;
  let shift = 16;
  for (let rank = RANK_COUNT - 1; rank >= 0 && shift >= 0; rank--) {
    if ((mask & (1 << rank)) === 0) continue;
    packed |= (rank + 2) << shift;
    shift -= 4;
  }
  PACKED[mask] = packed;
  const high = straightHigh(mask);
  UNSUITED[mask] = high
    ? (Category.Straight << CATEGORY_SHIFT) | (high << 16)
    : (Category.HighCard << CATEGORY_SHIFT) | packed;
  SUITED[mask] = high
    ? (Category.StraightFlush << CATEGORY_SHIFT) | (high << 16)
    : (Category.Flush << CATEGORY_SHIFT) | packed;
}

const packed = (mask: number): number => PACKED[mask] as number;

/**
 * Value of five cards described by the ranks appearing at least once (m1), twice (m2), three times
 * (m3) and four times (m4). `suited` matters only when all five ranks differ.
 */
export function valueFromMasks(
  m1: number,
  m2: number,
  m3: number,
  m4: number,
  suited: boolean,
): number {
  if (m2 === 0) return (suited ? SUITED[m1] : UNSUITED[m1]) as number;
  if (m4 !== 0) {
    return (Category.Quads << CATEGORY_SHIFT) | packed(m4) | (packed(m1 & ~m4) >> 4);
  }
  if (m3 !== 0) {
    return m2 === m3
      ? (Category.Trips << CATEGORY_SHIFT) | packed(m3) | (packed(m1 & ~m3) >> 4)
      : (Category.FullHouse << CATEGORY_SHIFT) | packed(m3) | (packed(m2 & ~m3) >> 4);
  }
  return (m2 & (m2 - 1)) === 0
    ? (Category.Pair << CATEGORY_SHIFT) | packed(m2) | (packed(m1 & ~m2) >> 4)
    : (Category.TwoPair << CATEGORY_SHIFT) | packed(m2) | (packed(m1 & ~m2) >> 8);
}
