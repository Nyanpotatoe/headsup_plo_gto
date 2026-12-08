import clsx from 'clsx';
import { useId, useMemo, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import type { MatrixCell } from '@/core';
import type { Action, MatrixStats } from '@/solutions';
import { actionColor } from './action-colors';
import { gridIndex } from './keyNav';
import { MatrixCellButton } from './MatrixCellButton';
import { MATRIX_SIZE, cellViews, isSameSelection } from './matrixModel';
import { cellShades, type MatrixMode } from './matrixShade';
import { MatrixTooltip } from './MatrixTooltip';
import { TooltipBubble } from './TooltipBubble';
import { useTooltipAnchor } from './useTooltipAnchor';

export interface RangeMatrixProps {
  stats: MatrixStats;
  actions: readonly Action[];
  selectedCell: MatrixCell | null;
  /** `null` clears (second click on the selected cell, or Escape). */
  onSelectCell: (cell: MatrixCell | null) => void;
  /** What cells are colored by: action frequencies, combos in range, or strategy EV. */
  mode?: MatrixMode;
  /**
   * Both triangles show, select and highlight the combined suited + offsuit group. Pass the same
   * value as `MatrixSelection.merged` so the filter matches what is shown.
   */
  mergeSuits?: boolean;
  /** Fill height is proportional to the cell's combos, relative to the fullest cell. */
  proportional?: boolean;
  className?: string;
}

const ROWS = Array.from({ length: MATRIX_SIZE }, (_, row) => row);

const cellElement = (e: SyntheticEvent): HTMLElement | null =>
  (e.target as Element).closest<HTMLElement>('[data-index]');

export function RangeMatrix({
  stats,
  actions,
  selectedCell,
  onSelectCell,
  mode = 'strategy',
  mergeSuits = false,
  proportional = false,
  className,
}: RangeMatrixProps) {
  const tooltipId = useId();
  const { anchor, show, hide } = useTooltipAnchor<number>();
  const [focused, setFocused] = useState<number | null>(null);
  const views = useMemo(() => cellViews(stats, mergeSuits), [stats, mergeSuits]);
  const colors = useMemo(() => actions.map((a) => actionColor(a, actions)), [actions]);
  const maxCombos = useMemo(() => Math.max(0, ...views.map((v) => v.stat.combos)), [views]);
  const shadeOf = useMemo(() => cellShades(views, mode), [views, mode]);
  const isSelected = (cell: MatrixCell) => isSameSelection(cell, selectedCell, mergeSuits);
  const selectedIndex = views.findIndex((v) => v.cell === selectedCell);
  const tabbable = focused ?? Math.max(selectedIndex, 0);
  const hovered = anchor ? views[anchor.key] : undefined;

  const reveal = (e: SyntheticEvent) => {
    const element = cellElement(e);
    if (element) show(element, Number(element.dataset.index));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      hide();
      if (selectedCell === null) return;
      e.preventDefault();
      onSelectCell(null);
      return;
    }
    const next = gridIndex(e.key, tabbable, MATRIX_SIZE, views.length);
    if (next === null) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  };

  return (
    <div
      role="grid"
      aria-label="Range matrix"
      aria-describedby={anchor ? tooltipId : undefined}
      className={clsx('grid h-full w-full grid-cols-13 grid-rows-13 gap-px', className)}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        const element = cellElement(e);
        const view = element && views[Number(element.dataset.index)];
        if (view) onSelectCell(isSelected(view.cell) ? null : view.cell);
      }}
      onMouseOver={reveal}
      onMouseLeave={hide}
      onFocus={(e) => {
        const element = cellElement(e);
        if (element) setFocused(Number(element.dataset.index));
        reveal(e);
      }}
      onBlur={(e) => {
        hide();
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null);
      }}
    >
      {ROWS.map((row) => (
        <div key={row} role="row" className="contents">
          {views.slice(row * MATRIX_SIZE, (row + 1) * MATRIX_SIZE).map((view, column) => {
            const index = row * MATRIX_SIZE + column;
            const shade = shadeOf?.(view.stat);
            return (
              <MatrixCellButton
                key={view.cell}
                index={index}
                label={view.label}
                stat={view.stat}
                colors={colors}
                height={proportional && maxCombos > 0 ? view.stat.combos / maxCombos : 1}
                shadeColor={shade?.color}
                shadeStrength={shade?.strength}
                selected={isSelected(view.cell)}
                tabbable={index === tabbable}
              />
            );
          })}
        </div>
      ))}
      {anchor && hovered && (
        <TooltipBubble anchor={anchor.element} id={tooltipId}>
          <MatrixTooltip view={hovered} actions={actions} totalCombos={stats.totalCombos} />
        </TooltipBubble>
      )}
    </div>
  );
}
