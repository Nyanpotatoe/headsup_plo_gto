/*
 * Hands cross the worker boundary as typed arrays: cloning hundreds of thousands of objects would
 * stall both threads. Combos of one class share their freqs/evs, here and after unpacking.
 */
import { formatCards } from '@/core';
import type { Hand } from '@/core';
import { handOfCombo } from './combos';
import type { HandStrategy, NodeState, StrategySummary } from './types';

export interface PackedHands {
  combos: Int32Array;
  weights: Float64Array;
  /** Per hand, an index into the class columns below. */
  classes: Int32Array;
  classCombos: Int32Array;
  actionCount: number;
  freqs: Float64Array;
  evs: Float64Array;
}

export interface PackedStrategy {
  node: NodeState;
  hands: PackedHands;
  summary: StrategySummary;
}

export interface PackedRange {
  combos: Int32Array;
  weights: Float64Array;
}

/**
 * Returns a function that materializes the i-th hand. Its key spells the class representative:
 * equal to `canonicalHand` preflop; postflop it groups the same hands but leaves the board out.
 */
export function handReader(packed: PackedHands): (i: number) => HandStrategy {
  const n = packed.actionCount;
  const shared: Pick<HandStrategy, 'key' | 'freqs' | 'evs'>[] = [];
  return (i) => {
    const cls = packed.classes[i] as number;
    let common = shared[cls];
    if (!common) {
      common = {
        key: formatCards(handOfCombo(packed.classCombos[cls] as number)),
        freqs: Array.from(packed.freqs.subarray(cls * n, (cls + 1) * n)),
        evs: Array.from(packed.evs.subarray(cls * n, (cls + 1) * n)),
      };
      shared[cls] = common;
    }
    return {
      key: common.key,
      hand: handOfCombo(packed.combos[i] as number),
      weight: packed.weights[i] as number,
      freqs: common.freqs,
      evs: common.evs,
    };
  };
}

export function rangeReader(packed: PackedRange): (i: number) => { hand: Hand; weight: number } {
  return (i) => ({
    hand: handOfCombo(packed.combos[i] as number),
    weight: packed.weights[i] as number,
  });
}
