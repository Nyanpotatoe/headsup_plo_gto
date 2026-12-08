import clsx from 'clsx';
import type { ReactNode } from 'react';
import type { Action } from '@/solutions';
import { actionColor } from '@/ui';
import type { MatrixMode } from '@/ui';
import { columnsFor } from './HandRow';
import { shortActionLabel } from './labels';
import { useStudyStore } from './useStudyStore';
import type { SortKey } from './useStudyStore';

function SortButton({
  column,
  title,
  color,
  className,
  children,
}: {
  column: SortKey;
  title: string;
  /** Action color underlining the label; a swatch would not fit with four actions. */
  color?: string;
  className?: string;
  children: ReactNode;
}) {
  const sort = useStudyStore((s) => s.sort);
  const cycle = useStudyStore((s) => s.cycleSort);
  const active = sort?.key === column ? sort : null;
  return (
    <button
      type="button"
      aria-label={`Sort by ${title}`}
      aria-pressed={active !== null}
      title={`Sort by ${title}`}
      onClick={() => cycle(column)}
      className={clsx(
        'flex min-w-0 cursor-pointer items-center justify-end gap-1 rounded-sm whitespace-nowrap',
        active ? 'text-text' : 'text-text-muted hover:text-text',
        className,
      )}
    >
      <span
        className={clsx('truncate', color && 'border-b-2')}
        style={color ? { borderColor: color } : undefined}
      >
        {children}
      </span>
      {active && <span aria-hidden="true">{active.ascending ? '↑' : '↓'}</span>}
    </button>
  );
}

export function HandTableHeader({
  view,
  actions,
}: {
  view: MatrixMode;
  actions: readonly Action[];
}) {
  return (
    <div
      role="row"
      className="grid h-7 items-center gap-2 border-b border-l-2 border-border border-l-transparent pr-2 text-xs"
      style={{ gridTemplateColumns: columnsFor(view, actions.length) }}
    >
      <span className="pl-5 text-text-muted">Hand</span>
      <SortButton column="weight" title="combos">
        Combos
      </SortButton>
      {view === 'strategy' && (
        <span className="flex min-w-0 justify-center gap-2 overflow-hidden">
          {actions.map((action, i) => (
            <SortButton
              key={action.id}
              column={`freq:${i}`}
              title={`${action.label} frequency`}
              color={actionColor(action, actions)}
            >
              {shortActionLabel(action)}
            </SortButton>
          ))}
        </span>
      )}
      {view === 'range' && <span className="text-center text-text-muted">Reach</span>}
      {view === 'ev' &&
        actions.map((action, i) => (
          <SortButton
            key={action.id}
            column={`actionEv:${i}`}
            title={`${action.label} EV`}
            color={actionColor(action, actions)}
          >
            {shortActionLabel(action)}
          </SortButton>
        ))}
      <SortButton column="ev" title="best-action EV">
        EV
      </SortButton>
    </div>
  );
}
