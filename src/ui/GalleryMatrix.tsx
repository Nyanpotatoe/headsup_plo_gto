import { useMemo, useState } from 'react';
import { EMPTY_SELECTION, type MatrixSelection } from '@/core';
import { LowPairSelect } from './LowPairSelect';
import type { MatrixMode } from './matrixShade';
import { Panel } from './Panel';
import { RangeMatrix } from './RangeMatrix';
import { SAMPLE_ACTIONS, sampleMatrixStats } from './gallerySample';
import { SegmentedControl } from './SegmentedControl';
import { SuitSelector } from './SuitSelector';
import { ANY_SUITS, sanitizeSelection } from './suitSelection';
import { Toggle } from './Toggle';

const MODES: readonly { id: MatrixMode; label: string }[] = [
  { id: 'strategy', label: 'Strategy' },
  { id: 'range', label: 'Range' },
  { id: 'ev', label: 'EV' },
];

export function GalleryMatrix() {
  const [selection, setSelection] = useState<MatrixSelection>({ ...EMPTY_SELECTION, cell: 'AKs' });
  const [mode, setMode] = useState<MatrixMode>('strategy');
  const [proportional, setProportional] = useState(false);
  const stats = useMemo(() => sampleMatrixStats(selection.cell), [selection.cell]);
  const merged = selection.merged === true;
  const change = (next: MatrixSelection) => setSelection(sanitizeSelection(next));

  return (
    <Panel
      title="Range matrix"
      actions={
        <>
          <SegmentedControl
            aria-label="Matrix mode"
            options={MODES}
            value={mode}
            onChange={setMode}
          />
          <Toggle
            label="Merge suited/offsuit"
            checked={merged}
            onChange={(next) => change({ ...selection, merged: next })}
          />
          <Toggle label="Proportional" checked={proportional} onChange={setProportional} />
        </>
      }
      bodyClassName="flex flex-col gap-2"
      className="h-[640px]"
    >
      <div className="flex flex-wrap items-center gap-3">
        <LowPairSelect
          options={stats.lowPairs}
          actions={SAMPLE_ACTIONS}
          value={selection.low}
          onChange={(low) => change({ ...selection, low })}
        />
        <SuitSelector value={selection} onChange={setSelection} />
      </div>
      <RangeMatrix
        stats={stats}
        actions={SAMPLE_ACTIONS}
        selectedCell={selection.cell}
        onSelectCell={(cell) => change({ ...selection, cell, low: null, suits: ANY_SUITS })}
        mode={mode}
        mergeSuits={merged}
        proportional={proportional}
        className="min-h-0 flex-1"
      />
    </Panel>
  );
}
