import clsx from 'clsx';
import { memo, useContext } from 'react';
import { ApproxContext } from '@/features/opponent';
import { fmtBb, fmtCombos, fmtPct } from '@/lib';
import type { Action } from '@/solutions';
import { FrequencyBar, HandCards, actionSegments } from '@/ui';
import type { MatrixMode } from '@/ui';
import { isCombo, maxOf } from './handGroups';
import type { TableRow } from './handGroups';

export const ROW_HEIGHT = 32;

/** Column template shared by the header and the rows. */
export function columnsFor(view: MatrixMode, actionCount: number): string {
  return view === 'ev'
    ? `6rem 3rem repeat(${actionCount}, minmax(0, 1fr)) 3rem`
    : '6rem 4.5rem minmax(0, 1fr) 3rem';
}

function ReachBar({ reach }: { reach: number }) {
  return (
    <span className="flex items-center gap-2">
      <span
        role="img"
        aria-label={`Reach ${fmtPct(reach)}`}
        className="flex h-3 flex-1 overflow-hidden rounded-sm bg-surface-2"
      >
        <span
          className="bg-accent"
          style={{ width: `${reach * 100}%`, opacity: 0.35 + 0.65 * reach }}
        />
      </span>
      <span className="w-12 text-right tabular-nums">{fmtPct(reach)}</span>
    </span>
  );
}

function ActionEvs({
  evs,
  actions,
  hidden,
}: {
  evs: readonly number[];
  actions: readonly Action[];
  hidden: boolean;
}) {
  const best = maxOf(evs);
  return actions.map((action, i) => {
    const ev = evs[i] ?? 0;
    if (hidden)
      return (
        <span key={action.id} className="text-right text-text-muted">
          -
        </span>
      );
    return (
      <span
        key={action.id}
        data-best={ev === best || undefined}
        title={`${action.label}: ${fmtBb(ev)} bb`}
        className={clsx(
          'rounded-sm px-1 text-right tabular-nums',
          ev === best ? 'bg-surface-2 font-semibold text-text' : 'text-text-muted',
        )}
      >
        {fmtBb(ev)}
      </span>
    );
  });
}

export interface HandRowProps {
  row: TableRow;
  view: MatrixMode;
  actions: readonly Action[];
  selected: boolean;
  expanded: boolean;
  onSelect: (row: TableRow) => void;
  onToggle: (key: string, expanded: boolean) => void;
}

export const HandRow = memo(function HandRow(props: HandRowProps) {
  const { row, view, actions, selected, expanded, onSelect, onToggle } = props;
  const combo = isCombo(row) ? row.combo : null;
  const group = isCombo(row) ? row.parent : row;
  // A group row shows its first combo's cards, but the numbers of the whole group.
  const shown = combo ?? (group.hands[0] as NonNullable<typeof combo>);
  const { freqs, evs } = combo ?? group;
  const count = group.hands.length;
  const weight = combo ? combo.weight : group.weight;
  // An approximate result shows EVs for groups only, never for one hand.
  const hideEv = useContext(ApproxContext) && (combo !== null || count === 1);

  return (
    <div
      role="row"
      aria-selected={selected}
      aria-label={`${combo ? 'Combo' : 'Hand'} ${shown.hand.join('')}`}
      onClick={() => onSelect(row)}
      className={clsx(
        'grid h-8 cursor-pointer items-center gap-2 border-b border-l-2 border-b-border pr-2 text-xs',
        selected ? 'border-l-accent bg-surface-2' : 'border-l-transparent hover:bg-surface-2',
      )}
      style={{ gridTemplateColumns: columnsFor(view, actions.length) }}
    >
      <span role="gridcell" className="flex items-center">
        {!combo && count > 1 ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${shown.hand.join('')}`}
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(group.id, !expanded);
            }}
            className="h-6 w-5 cursor-pointer text-text-muted hover:text-text"
          >
            {expanded ? '▾' : '▸'}
          </button>
        ) : (
          <span className={combo ? 'w-7' : 'w-5'} />
        )}
        <HandCards hand={shown.hand} size="xs" />
      </span>
      <span role="gridcell" className="text-right tabular-nums">
        {fmtCombos(weight)}
        {!combo && view !== 'ev' && <span className="text-text-muted"> /{count}</span>}
      </span>
      {view === 'strategy' && (
        <span role="gridcell">
          <FrequencyBar segments={actionSegments(actions, freqs)} />
        </span>
      )}
      {view === 'range' && (
        <span role="gridcell">
          <ReachBar reach={combo ? combo.weight : group.weight / count} />
        </span>
      )}
      {view === 'ev' && <ActionEvs evs={evs} actions={actions} hidden={hideEv} />}
      <span role="gridcell" className="text-right tabular-nums">
        {hideEv ? '-' : fmtBb(combo ? maxOf(combo.evs) : group.bestEv)}
      </span>
    </div>
  );
});
