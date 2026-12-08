import type { GroupStat } from '@/solutions';
import type { CellView } from './matrixModel';

export type MatrixMode = 'strategy' | 'range' | 'ev';

export interface CellShade {
  color: string;
  /** Opacity of the shade over the cell background. */
  strength: number;
}

/* The floor keeps small non-zero values distinct from an empty cell; the cap keeps labels legible. */
const FLOOR = 0.12;
const CEILING = 0.9;

const scaled = (ratio: number): number => FLOOR + (CEILING - FLOOR) * ratio;

/**
 * Per-cell shading for the single-value views; null in strategy mode. Both scales are relative to
 * the extreme cell on screen: range by combos, EV by magnitude with the sign picking the token.
 */
export function cellShades(
  views: readonly CellView[],
  mode: MatrixMode,
): ((stat: GroupStat) => CellShade) | null {
  if (mode === 'strategy') return null;
  const magnitude = (stat: GroupStat) => (mode === 'range' ? stat.combos : Math.abs(stat.ev));
  const max = Math.max(0, ...views.filter((v) => v.stat.combos > 0).map((v) => magnitude(v.stat)));
  return (stat) => ({
    color:
      mode === 'range'
        ? 'var(--color-accent)'
        : stat.ev < 0
          ? 'var(--color-negative)'
          : 'var(--color-positive)',
    strength: scaled(max > 0 ? magnitude(stat) / max : 0),
  });
}
