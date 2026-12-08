import { MATRIX_CELLS, lowPairOptions, parseHand, type Hand, type MatrixCell } from '@/core';
import { createRng, type Rng } from '@/lib';
import type { Action, GroupStat, MatrixStats } from '@/solutions';

/** Fake data for the dev gallery. */
export const SAMPLE_ACTIONS: readonly Action[] = [
  { id: 'f', kind: 'fold', amount: 0, label: 'Fold' },
  { id: 'c', kind: 'call', amount: 2, label: 'Call 2' },
  { id: 'r33', kind: 'raise', amount: 4, sizeFrac: 0.33, label: 'Raise 33%' },
  { id: 'r66', kind: 'raise', amount: 6, sizeFrac: 0.66, label: 'Raise 66%' },
  { id: 'r100', kind: 'raise', amount: 8, sizeFrac: 1, label: 'Raise Pot' },
  { id: 'allin', kind: 'allin', amount: 100, label: 'All-in 100' },
];

export const SAMPLE_HANDS: readonly Hand[] = ['AsAhKsKh', 'JhTc9h8c', 'AdKc8h3s', '7s6s5d4d'].map(
  parseHand,
);

function randomStat(key: string, rng: Rng, strength: number, maxCombos: number): GroupStat {
  // Stronger groups raise more and fold less, so the sample matrix has a readable shape.
  const bias = [1 - strength, 0.5, strength * 0.6, strength * 0.5, strength * 0.7, 0.05];
  const raw = bias.map((b) => b * b * rng.next());
  const total = raw.reduce((a, b) => a + b, 0);
  return {
    key,
    combos: rng.next() < 0.08 ? 0 : (0.15 + 0.85 * rng.next()) * maxCombos,
    freqs: raw.map((r) => r / total),
    ev: strength * 4 - 1 + rng.next(),
  };
}

export function sampleMatrixStats(cell: MatrixCell | null): MatrixStats {
  const rng = createRng('gallery');
  const cells = Object.fromEntries(
    MATRIX_CELLS.map((key, i) => {
      const strength = 1 - (Math.floor(i / 13) + (i % 13)) / 26;
      return [key, randomStat(key, rng, 0.05 + strength * 0.9, 1200)];
    }),
  );
  const lowRng = createRng(`gallery:${cell}`);
  const lowPairs = cell
    ? lowPairOptions(cell).map((low, i, all) =>
        randomStat(low, lowRng, 0.9 - (0.8 * i) / all.length, 24),
      )
    : [];
  const totalCombos = Object.values(cells).reduce((sum, s) => sum + s.combos, 0);
  return { cells, lowPairs, totalCombos };
}
