import { MATRIX_CELLS, lowPairOptions } from '@/core';
import type { MatrixSelection } from '@/core';
import { cellIndex, createMatrixMatcher } from './matrixIndex';
import type { GroupStat, MatrixStats } from './types';

/** Visits every hand in a node's range. `offset` locates its row in `freqs` / `evs`. */
export type RangeVisitor = (visit: (id: number, weight: number, offset: number) => void) => void;

export interface MatrixSource {
  actionCount: number;
  freqs: Float64Array;
  evs: Float64Array;
  forEach: RangeVisitor;
}

function createGroups(count: number, source: MatrixSource) {
  const n = source.actionCount;
  const combos = new Float64Array(count);
  const ev = new Float64Array(count);
  const freqs = new Float64Array(count * n);
  return {
    add(group: number, weight: number, offset: number): void {
      combos[group] = (combos[group] as number) + weight;
      for (let a = 0; a < n; a++) {
        const share = weight * (source.freqs[offset + a] as number);
        freqs[group * n + a] = (freqs[group * n + a] as number) + share;
        ev[group] = (ev[group] as number) + share * (source.evs[offset + a] as number);
      }
    },
    stat(group: number, key: string): GroupStat {
      const total = combos[group] ?? 0;
      const mean = (x: number) => (total > 0 ? x / total : 0);
      return {
        key,
        combos: total,
        freqs: Array.from({ length: n }, (_, a) => mean(freqs[group * n + a] ?? 0)),
        ev: mean(ev[group] ?? 0),
      };
    },
  };
}

export function matrixStats(source: MatrixSource, selection: MatrixSelection): MatrixStats {
  const index = cellIndex();
  // The selected cell must not narrow the grid, nor the chosen low pair its own dropdown.
  const inGrid = createMatrixMatcher({ ...selection, cell: null });
  const inCell = selection.cell === null ? null : createMatrixMatcher({ ...selection, low: null });
  const grid = createGroups(MATRIX_CELLS.length, source);
  const lows = createGroups(index.lows.length, source);
  let totalCombos = 0;
  source.forEach((id, weight, offset) => {
    if (inGrid(id)) {
      totalCombos += weight;
      grid.add(index.cell[id] as number, weight, offset);
    }
    if (inCell?.(id)) lows.add(index.low[id] as number, weight, offset);
  });
  return {
    cells: Object.fromEntries(MATRIX_CELLS.map((cell, i) => [cell, grid.stat(i, cell)])),
    lowPairs:
      selection.cell === null
        ? []
        : lowPairOptions(selection.cell).map((low) => lows.stat(index.lows.indexOf(low), low)),
    totalCombos,
  };
}
