import { fmtBb, fmtCombos, fmtPct } from '@/lib';
import type { Action } from '@/solutions';
import { actionSegments } from './action-colors';
import type { CellView } from './matrixModel';
import { SegmentList } from './SegmentList';

export interface MatrixTooltipProps {
  view: CellView;
  actions: readonly Action[];
  totalCombos: number;
}

export function MatrixTooltip({ view, actions, totalCombos }: MatrixTooltipProps) {
  const { label, stat } = view;
  return (
    <div className="flex min-w-36 flex-col gap-1 tabular-nums">
      <strong className="text-sm">{label}</strong>
      <span className="text-text-muted">
        {fmtCombos(stat.combos)} combos, {fmtPct(totalCombos > 0 ? stat.combos / totalCombos : 0)}{' '}
        of range
      </span>
      {stat.combos > 0 && (
        <>
          <SegmentList segments={actionSegments(actions, stat.freqs)} />
          <span>EV {fmtBb(stat.ev)} bb</span>
        </>
      )}
    </div>
  );
}
