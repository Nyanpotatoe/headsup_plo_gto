import clsx from 'clsx';
import { memo } from 'react';
import { fmtCombos } from '@/lib';
import type { GroupStat } from '@/solutions';

export interface MatrixCellButtonProps {
  index: number;
  label: string;
  stat: GroupStat;
  /** Action colors aligned to `stat.freqs`; must be referentially stable for the memo to hold. */
  colors: readonly string[];
  /** Filled share of the cell height, 0..1. */
  height: number;
  /** When set, the fill is this one color instead of the action bars. */
  shadeColor?: string;
  shadeStrength?: number;
  selected: boolean;
  tabbable: boolean;
}

/** Events are delegated to the grid, so every prop here is plain data and cells stay memoized. */
export const MatrixCellButton = memo(function MatrixCellButton({
  index,
  label,
  stat,
  colors,
  height,
  shadeColor,
  shadeStrength,
  selected,
  tabbable,
}: MatrixCellButtonProps) {
  const empty = stat.combos <= 0;
  return (
    <button
      type="button"
      role="gridcell"
      data-index={index}
      aria-selected={selected}
      aria-label={`${label}, ${empty ? 'not in range' : `${fmtCombos(stat.combos)} combos`}`}
      tabIndex={tabbable ? 0 : -1}
      className={clsx(
        'relative min-h-7 min-w-0 cursor-pointer overflow-hidden rounded-sm bg-surface-2 text-left',
        selected && 'z-10 outline-2 outline-offset-0 outline-accent',
      )}
    >
      {!empty && (
        <span
          data-fill
          className="absolute inset-x-0 bottom-0 flex"
          style={{ height: `${height * 100}%` }}
        >
          {shadeColor ? (
            <span
              data-shade
              className="w-full"
              style={{ backgroundColor: shadeColor, opacity: shadeStrength }}
            />
          ) : (
            stat.freqs.map((freq, i) =>
              freq > 0 ? (
                <span key={i} style={{ width: `${freq * 100}%`, backgroundColor: colors[i] }} />
              ) : null,
            )
          )}
        </span>
      )}
      <span
        className={clsx(
          'absolute top-0.5 left-1 text-xs font-medium',
          empty ? 'text-text-muted' : 'text-white [text-shadow:0_0_3px_var(--color-bg)]',
        )}
      >
        {label}
      </span>
    </button>
  );
});
