import type { Action, GroupStat, MatrixStats } from '@/solutions';
import { MATRIX_CELLS } from '@/core';

/** Shared fixtures for the ui tests. */
export const TEST_ACTIONS: readonly Action[] = [
  { id: 'f', kind: 'fold', amount: 0, label: 'Fold' },
  { id: 'c', kind: 'call', amount: 1, label: 'Call 1' },
  { id: 'r100', kind: 'raise', amount: 3, label: 'Raise Pot' },
];

export const testStat = (key: string, combos: number, freqs = [0.2, 0.3, 0.5]): GroupStat => ({
  key,
  combos,
  freqs,
  ev: 1.5,
});

/** Every cell empty except the ones listed. */
export function testStats(
  filled: readonly GroupStat[],
  lowPairs: readonly GroupStat[] = [],
): MatrixStats {
  const cells: Record<string, GroupStat> = Object.fromEntries(
    MATRIX_CELLS.map((key) => [key, testStat(key, 0, [0, 0, 0])]),
  );
  for (const stat of filled) cells[stat.key] = stat;
  return { cells, lowPairs, totalCombos: filled.reduce((sum, s) => sum + s.combos, 0) };
}
