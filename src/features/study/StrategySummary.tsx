import clsx from 'clsx';
import { fmtBb, fmtCombos } from '@/lib';
import type { Action, NodeState, StrategySummary as Summary } from '@/solutions';
import { ActionLegend, FrequencyBar, Spinner, actionSegments } from '@/ui';

export interface StrategySummaryProps {
  node: NodeState;
  /** Over the hands passing the filters; undefined until this node's strategy has arrived. */
  shown: Summary | undefined;
  /** Over the whole range. */
  full: Summary | undefined;
  filtered: boolean;
  loading: boolean;
  onAct: (action: Action) => void;
}

export function StrategySummary(props: StrategySummaryProps) {
  const { node, shown, full, filtered, loading, onAct } = props;
  const empty = shown !== undefined && shown.totalCombos <= 0;
  const ev = shown && !empty ? Number(shown.ev.toFixed(2)) : 0;
  const segments = (summary: Summary | undefined) =>
    summary && summary.totalCombos > 0 ? actionSegments(node.actions, summary.freqs) : [];

  return (
    <section aria-label="Strategy summary" className="flex shrink-0 flex-col gap-2 p-2">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold">{node.toAct} strategy</h2>
        {loading && <Spinner size="sm" label="Loading strategy" />}
        <p className="ml-auto text-xs whitespace-nowrap text-text-muted tabular-nums">
          <span className="text-text">{shown ? fmtCombos(shown.totalCombos) : '...'}</span>
          {filtered && full && ` of ${fmtCombos(full.totalCombos)}`} combos
          <span className="ml-3">EV </span>
          <span className={clsx(ev > 0 ? 'text-positive' : ev < 0 ? 'text-negative' : 'text-text')}>
            {shown && !empty ? `${fmtBb(shown.ev)} bb` : '-'}
          </span>
        </p>
      </div>
      {/* Stacked chips keep every action on one row, even with three bet sizes. */}
      <ActionLegend
        actions={node.actions}
        freqs={empty ? undefined : shown?.freqs}
        onSelect={onAct}
        size="md"
        className="flex-nowrap [&>button]:h-11 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:flex-col [&>button]:justify-center [&>button]:gap-0 [&>button]:px-1"
      />
      <FrequencyBar segments={segments(shown)} height={16} />
      {filtered && (
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <span className="shrink-0">Full range</span>
          <FrequencyBar segments={segments(full)} height={4} className="flex-1" />
        </div>
      )}
    </section>
  );
}
