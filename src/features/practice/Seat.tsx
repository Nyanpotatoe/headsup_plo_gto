import clsx from 'clsx';
import type { Hand, Player } from '@/core';
import { fmtBb } from '@/lib';
import { ActionChip, HandCards, Stat } from '@/ui';
import type { LogEntry } from './hand';

export interface SeatProps {
  player: Player;
  isHero: boolean;
  /** Absent while the cards stay face down. */
  hand?: Hand;
  /** Folded cards stay on the table, greyed out. */
  folded: boolean;
  stack: number;
  committed: number;
  toAct: boolean;
  lastAction?: Extract<LogEntry, { kind: 'action' }>;
}

function Cards({ isHero, hand, folded }: SeatProps) {
  return (
    <span
      data-folded={folded || undefined}
      className={clsx('inline-flex', folded && 'motion-fold opacity-40 grayscale')}
    >
      {!hand ? (
        <HandCards faceDown size="md" motion="deal" />
      ) : isHero ? (
        <HandCards hand={hand} size="md" motion="deal" />
      ) : (
        // At once: a delayed flip would leave a gap where the face-down cards were.
        <HandCards hand={hand} size="md" motion="flip" />
      )}
    </span>
  );
}

export function Seat(props: SeatProps) {
  const { player, isHero, stack, committed, toAct, lastAction } = props;
  const name = isHero ? 'Hero' : 'Villain';
  return (
    <div
      role="group"
      aria-label={`${name} seat`}
      data-to-act={toAct || undefined}
      className="flex shrink-0 flex-col items-center gap-2"
    >
      <Cards {...props} />
      <div
        className={clsx(
          'flex items-center gap-4 rounded-md border bg-surface px-3 py-1',
          toAct ? 'motion-turn border-accent ring-2 ring-accent' : 'border-border',
        )}
      >
        <div className="flex items-center gap-2">
          <span className="font-medium">{name}</span>
          <span className="text-xs text-text-muted">{player}</span>
          {player === 'SB' && (
            <span
              aria-label="Dealer button"
              role="img"
              className="inline-flex size-4 items-center justify-center rounded-full bg-text text-xs font-semibold text-bg"
            >
              D
            </span>
          )}
        </div>
        <Stat label="Stack" value={fmtBb(stack)} />
        <Stat label="In front" value={fmtBb(committed)} />
        <span className="flex w-28 justify-end">
          {lastAction && <ActionChip label={lastAction.label} color={lastAction.color} />}
        </span>
      </div>
    </div>
  );
}
