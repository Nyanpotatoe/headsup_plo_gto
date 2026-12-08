import { assert } from './assert';

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  pick<T>(arr: readonly T[]): T;
  /** Index drawn proportionally to non-negative weights; zero-weight entries are never drawn. */
  weightedIndex(weights: readonly number[]): number;
}

/** 32-bit FNV-1a. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Numeric seeds are truncated to uint32; string seeds are hashed. */
export function createRng(seed: number | string): Rng {
  const next = mulberry32(typeof seed === 'string' ? hashString(seed) : seed);

  const int = (maxExclusive: number): number => {
    assert(
      Number.isInteger(maxExclusive) && maxExclusive > 0,
      `int: maxExclusive must be a positive integer, got ${maxExclusive}`,
    );
    return Math.floor(next() * maxExclusive);
  };

  return {
    next,
    int,
    pick<T>(arr: readonly T[]): T {
      assert(arr.length > 0, 'pick: empty array');
      return arr[int(arr.length)] as T;
    },
    weightedIndex(weights: readonly number[]): number {
      let total = 0;
      for (const w of weights) {
        assert(Number.isFinite(w) && w >= 0, `weightedIndex: invalid weight ${w}`);
        total += w;
      }
      assert(total > 0, 'weightedIndex: weights sum to zero');
      let remaining = next() * total;
      let last = 0;
      for (const [i, w] of weights.entries()) {
        if (w === 0) continue;
        remaining -= w;
        if (remaining < 0) return i;
        last = i;
      }
      // Floating-point drift can leave a sliver of `remaining` after the final weight.
      return last;
    },
  };
}
