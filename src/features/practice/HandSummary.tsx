import clsx from 'clsx';
import { useState } from 'react';
import { fmtBb } from '@/lib';
import { GradeBadge } from '@/ui';
import { DecisionDetail } from './DecisionDetail';
import { STREET_NAMES, describeResult } from './describe';
import type { TableHand } from './hand';

/** Every decision of a finished hand; one of them (the last, at first) is opened up below. */
export function HandSummary({ hand }: { hand: TableHand }) {
  const { decisions } = hand;
  const [picked, setPicked] = useState<number | null>(null);
  const index = picked ?? decisions.length - 1;
  const selected = decisions[index];
  return (
    <div className="flex flex-col gap-3">
      <p aria-label="Result" className="rounded-sm bg-surface-2 px-2 py-1 text-xs font-medium">
        {describeResult(hand)}
      </p>
      {decisions.length === 0 ? (
        <p className="text-xs text-text-muted">The hand ended before you had a decision.</p>
      ) : (
        <ul aria-label="Decisions" className="flex flex-col gap-1">
          {decisions.map((d, i) => (
            <li key={d.node.path.join('.')}>
              <button
                type="button"
                aria-pressed={i === index}
                onClick={() => setPicked(i)}
                className={clsx(
                  'flex w-full cursor-pointer items-center gap-3 rounded-sm border-l-2 px-2 py-1 text-left text-xs',
                  i === index
                    ? 'border-accent bg-surface-2'
                    : 'border-transparent hover:bg-surface-2',
                )}
              >
                <span className="w-14 text-text-muted">{STREET_NAMES[d.node.street]}</span>
                <span className="flex-1">
                  {d.node.actions.find((a) => a.id === d.chosenId)?.label}
                </span>
                <span className="tabular-nums">{fmtBb(d.evLoss)}</span>
                <span className="flex w-20 justify-end">
                  <GradeBadge grade={d.grade} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <div className="border-t border-border pt-3">
          <DecisionDetail decision={selected} hero={hand.hero} reveal />
        </div>
      )}
    </div>
  );
}
