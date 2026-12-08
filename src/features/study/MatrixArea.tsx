import clsx from 'clsx';
import { useState, type KeyboardEvent } from 'react';
import type { MatrixSelection } from '@/core';
import { useMatrix } from '@/solutions';
import type { MatrixStats, NodeState } from '@/solutions';
import {
  Button,
  LowPairSelect,
  RangeMatrix,
  Skeleton,
  Spinner,
  SuitSelector,
  Tabs,
  Toggle,
} from '@/ui';
import type { MatrixMode } from '@/ui';
import {
  clearedSelection,
  escapeSelection,
  isNarrowed,
  withCell,
  withLow,
  withMerged,
} from './selection';
import { useStudyStore } from './useStudyStore';

const VIEWS: readonly { id: MatrixMode; label: string }[] = [
  { id: 'strategy', label: 'Strategy' },
  { id: 'range', label: 'Range' },
  { id: 'ev', label: 'EV' },
];

/** Stats paired with the node they describe, so stale colors never meet another node's actions. */
function useShownMatrix(node: NodeState, selection: MatrixSelection) {
  const matrix = useMatrix(node.spotId, node.path, selection);
  const [shown, setShown] = useState<{ stats: MatrixStats; node: NodeState } | null>(null);
  if (!matrix.loading && matrix.data && (shown?.stats !== matrix.data || shown.node !== node)) {
    setShown({ stats: matrix.data, node });
  }
  return { shown, loading: matrix.loading, error: matrix.error };
}

export function MatrixArea({
  node,
  selection,
  onSelection,
}: {
  node: NodeState;
  selection: MatrixSelection;
  onSelection: (selection: MatrixSelection) => void;
}) {
  const view = useStudyStore((s) => s.view);
  const setView = useStudyStore((s) => s.setView);
  const proportional = useStudyStore((s) => s.proportional);
  const setProportional = useStudyStore((s) => s.setProportional);
  const { shown, loading, error } = useShownMatrix(node, selection);

  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    const next = escapeSelection(selection);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    onSelection(next);
  };

  return (
    <section
      aria-label="Range matrix area"
      className="flex min-w-0 flex-1 flex-col gap-2 rounded-md border border-border bg-surface p-2"
      // Open dropdowns stop their own Escape, so only unhandled ones arrive here.
      onKeyDown={onEscape}
    >
      <div className="flex items-end justify-between gap-3 border-b border-border">
        <Tabs
          aria-label="Matrix view"
          tabs={VIEWS}
          value={view}
          onChange={setView}
          className="border-b-0"
        />
        <div className="flex items-center gap-3 pb-1">
          {loading && <Spinner size="sm" label="Loading matrix" />}
          <Toggle
            label="Merge suited/offsuit"
            checked={selection.merged === true}
            onChange={(merged) => onSelection(withMerged(selection, merged))}
          />
          <Toggle label="Proportional" checked={proportional} onChange={setProportional} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <LowPairSelect
          options={shown?.stats.lowPairs ?? []}
          actions={shown?.node.actions ?? []}
          value={selection.low}
          onChange={(low) => onSelection(withLow(selection, low))}
          disabled={selection.cell === null}
          className="w-32"
        />
        <SuitSelector value={selection} onChange={onSelection} />
        <Button
          size="sm"
          variant="ghost"
          disabled={!isNarrowed(selection)}
          onClick={() => onSelection(clearedSelection(selection))}
        >
          Reset
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-negative">
          Matrix failed: {error.message}
        </p>
      )}
      <div
        className={clsx('min-h-0 flex-1 overflow-auto', loading && shown && 'opacity-70')}
        // The grid clears the cell on Escape itself; intercept so the inner levels go first.
        onKeyDownCapture={onEscape}
      >
        {shown ? (
          <RangeMatrix
            stats={shown.stats}
            actions={shown.node.actions}
            selectedCell={selection.cell}
            onSelectCell={(cell) => onSelection(withCell(selection, cell))}
            mode={view}
            mergeSuits={selection.merged === true}
            proportional={proportional}
          />
        ) : (
          <Skeleton className="h-full w-full" />
        )}
      </div>
    </section>
  );
}
