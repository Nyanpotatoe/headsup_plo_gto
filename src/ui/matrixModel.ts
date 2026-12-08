import { MATRIX_CELLS, type MatrixCell } from '@/core';
import type { GroupStat, MatrixStats } from '@/solutions';
import { combineStats } from './groupStats';

export const MATRIX_SIZE = 13;

export interface CellView {
  cell: MatrixCell;
  /** `AKs`, or `AK` when suited and offsuit are merged. */
  label: string;
  stat: GroupStat;
}

const mirrorOf = (cell: MatrixCell): MatrixCell | null => {
  if (cell.length < 3) return null;
  return `${cell.slice(0, 2)}${cell.endsWith('s') ? 'o' : 's'}`;
};

/** Whether `cell` is part of the selection; merged, either half selects both. */
export function isSameSelection(
  cell: MatrixCell,
  selected: MatrixCell | null,
  merged: boolean,
): boolean {
  if (selected === null) return false;
  return cell === selected || (merged && mirrorOf(cell) === selected);
}

const emptyStat = (key: string): GroupStat => ({ key, combos: 0, freqs: [], ev: 0 });

export function cellViews(stats: MatrixStats, mergeSuits: boolean): CellView[] {
  return MATRIX_CELLS.map((cell) => {
    const own = stats.cells[cell] ?? emptyStat(cell);
    const mirror = mergeSuits ? mirrorOf(cell) : null;
    if (mirror === null) return { cell, label: cell, stat: own };
    const label = cell.slice(0, 2);
    return {
      cell,
      label,
      stat: combineStats(label, [own, stats.cells[mirror] ?? emptyStat(mirror)]),
    };
  });
}
