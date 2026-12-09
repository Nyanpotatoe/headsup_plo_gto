import clsx from 'clsx';
import { useContext, useMemo } from 'react';
import { categorizePostflop, categorizePreflop } from '@/core';
import type { Board, Hand } from '@/core';
import { ApproxContext } from '@/features/opponent';
import { fmtBb, fmtPct } from '@/lib';
import type { HandStrategy, NodeState } from '@/solutions';
import { FrequencyBar, HandCards, Spinner, actionColor } from '@/ui';
import { maxOf } from './handGroups';
import { DRAW_LABELS, MADE_LABELS, PREFLOP_LABELS } from './labels';

function describeHand(hand: Hand, board: Board): string {
  if (board.length < 3) {
    return categorizePreflop(hand)
      .map((tag) => PREFLOP_LABELS[tag])
      .join(', ');
  }
  const { made, isNuts, draws } = categorizePostflop(hand, board);
  const madeText = `${MADE_LABELS[made]}${isNuts ? ' (nuts)' : ''}`;
  return [madeText, ...draws.map((d) => DRAW_LABELS[d])].join(', ');
}

function ActionTable({ node, strategy }: { node: NodeState; strategy: HandStrategy }) {
  const best = maxOf(strategy.evs);
  const hideEv = useContext(ApproxContext);
  return (
    <table className="w-full text-xs">
      <thead className="leading-4">
        <tr className="text-text-muted">
          <th className="text-left font-normal">Action</th>
          <th className="w-2/5 text-left font-normal">Frequency</th>
          {!hideEv && <th className="text-right font-normal">EV</th>}
          {!hideEv && <th className="text-right font-normal">EV loss</th>}
        </tr>
      </thead>
      <tbody>
        {node.actions.map((action, i) => {
          const freq = strategy.freqs[i] ?? 0;
          const ev = strategy.evs[i] ?? 0;
          const loss = best - ev;
          const color = actionColor(action, node.actions);
          return (
            <tr key={action.id} className="h-5 leading-4">
              <td className="whitespace-nowrap">
                <span
                  aria-hidden="true"
                  className="mr-1 inline-block size-2 rounded-sm"
                  style={{ backgroundColor: color }}
                />
                {action.label}
              </td>
              <td>
                <span className="flex items-center gap-2 px-1">
                  <FrequencyBar
                    segments={[{ value: freq, color, label: action.label }]}
                    height={8}
                    tooltip={false}
                    className="flex-1"
                  />
                  <span className="w-11 text-right tabular-nums">{fmtPct(freq)}</span>
                </span>
              </td>
              {!hideEv && (
                <td className={clsx('text-right tabular-nums', ev === best && 'font-semibold')}>
                  {fmtBb(ev)}
                </td>
              )}
              {!hideEv && (
                <td className={clsx('text-right tabular-nums', loss > 0.005 && 'text-negative')}>
                  {fmtBb(loss > 0.005 ? -loss : 0)}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function HandDetail({
  node,
  hand,
  strategy,
  loading,
}: {
  node: NodeState;
  hand: Hand | null;
  strategy: HandStrategy | null | undefined;
  loading: boolean;
}) {
  const description = useMemo(() => hand && describeHand(hand, node.board), [hand, node.board]);
  // With nothing selected the panel shrinks to a line, leaving the height to the table.
  if (!hand) {
    return (
      <section
        aria-label="Selected hand"
        className="shrink-0 border-t border-border p-2 text-center text-xs text-text-muted"
      >
        No hand selected. Pick a row to see its EVs.
      </section>
    );
  }
  return (
    <section
      aria-label="Selected hand"
      // As tall as its actions need, so that the table above keeps every spare row.
      className="flex max-h-44 shrink-0 flex-col gap-1 overflow-auto border-t border-border px-2 py-1"
    >
      <div className="flex items-center gap-2">
        <HandCards hand={hand} size="sm" />
        <p className="min-w-0 flex-1 text-xs text-text-muted">{description}</p>
        {strategy && !loading && (
          <p className="text-right text-xs whitespace-nowrap">
            <span className="text-text-muted">Reach </span>
            <span className="tabular-nums">{fmtPct(strategy.weight)}</span>
            {strategy.equity !== undefined && (
              <span className="block">
                <span className="text-text-muted">Equity </span>
                <span className="tabular-nums">{fmtPct(strategy.equity)}</span>
              </span>
            )}
          </p>
        )}
      </div>
      {strategy && !loading ? (
        <ActionTable node={node} strategy={strategy} />
      ) : (
        <Spinner size="sm" label="Loading hand" />
      )}
    </section>
  );
}
