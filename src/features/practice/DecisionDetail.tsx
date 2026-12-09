import clsx from 'clsx';
import { Link } from 'react-router';
import type { Hand } from '@/core';
import { ApproxBadge, isApproximate } from '@/features/opponent';
import { fmtBb, fmtPct } from '@/lib';
import { ActionLegend, FrequencyBar, GradeBadge, actionColor, actionSegments } from '@/ui';
import type { Decision } from './hand';
import { studyLink } from './studyLink';

function EvList({ decision }: { decision: Decision }) {
  const { node, chosenId, freqs } = decision;
  // An approximate result grades on single hands but shows only the hand class's EV.
  const evs = isApproximate(decision) ? decision.groupEvs : decision.evs;
  const best = evs ? Math.max(...evs) : 0;
  return (
    <table className="w-full border-separate border-spacing-y-1 text-xs tabular-nums">
      <thead>
        <tr className="text-text-muted">
          <th className="px-2 text-left font-medium">Action</th>
          <th className="px-2 text-right font-medium">Freq</th>
          {evs && (
            <th className="px-2 text-right font-medium">
              {isApproximate(decision) ? 'Class EV (bb)' : 'EV (bb)'}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {node.actions.map((action, i) => {
          const chosen = action.id === chosenId;
          const cell = clsx('h-7 border-y px-2', chosen ? 'border-accent' : 'border-transparent');
          return (
            <tr key={action.id} aria-current={chosen || undefined} className="bg-surface-2">
              <td className={clsx(cell, 'rounded-l-sm border-l')}>
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-sm"
                    style={{ backgroundColor: actionColor(action, node.actions) }}
                  />
                  {action.label}
                  {chosen && <span className="text-text-muted">(you)</span>}
                </span>
              </td>
              <td className={clsx(cell, 'text-right')}>{fmtPct(freqs[i] ?? 0)}</td>
              {evs && (
                <td
                  className={clsx(
                    cell,
                    'rounded-r-sm border-r text-right',
                    evs[i] === best && 'font-semibold text-positive',
                  )}
                >
                  {fmtBb(evs[i] ?? 0)}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Grade and cost of one decision, plus the hand's strategy where `reveal` allows it. */
export function DecisionDetail({
  decision,
  hero,
  reveal,
}: {
  decision: Decision;
  hero: Hand;
  reveal: boolean;
}) {
  const { node, chosenId, freqs, grade, evLoss, evLossPct } = decision;
  const chosen = node.actions.find((a) => a.id === chosenId);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <GradeBadge grade={grade} />
        <span className="font-medium">{chosen?.label}</span>
        <ApproxBadge quality={decision.quality} seRoot={decision.seRoot} />
        <span className="ml-auto text-xs text-text-muted tabular-nums">
          EV loss {fmtBb(evLoss)}bb ({fmtPct(evLossPct)} pot)
        </span>
      </div>
      {reveal ? (
        <>
          <FrequencyBar segments={actionSegments(node.actions, freqs)} height={20} />
          <ActionLegend actions={node.actions} freqs={freqs} />
          <EvList decision={decision} />
          <Link
            to={studyLink(node, hero)}
            className="self-start rounded-sm text-xs text-text-muted underline hover:text-text"
          >
            Open in Study
          </Link>
        </>
      ) : (
        <p className="text-xs text-text-muted">The strategy is shown when the hand ends.</p>
      )}
    </div>
  );
}
