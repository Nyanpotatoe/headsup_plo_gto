/*
 * The strip between a seat and the middle of the table where that player's chips sit. Chips slide in
 * from the seat, gather into the pot when the betting closes, and the pot slides back to a winner.
 * The offsets match the fixed layout of the felt.
 */
import clsx from 'clsx';
import type { CSSProperties } from 'react';
import type { Player } from '@/core';
import { fmtBb } from '@/lib';
import { motionDelay } from '@/ui';
import type { TableHand } from './hand';

export type Side = 'top' | 'bottom';

/** Pixels from the spot to the player's seat and to the pot, downwards positive. */
const OFFSETS: Readonly<Record<Side, { seat: number; pot: number }>> = {
  top: { seat: -44, pot: 132 },
  bottom: { seat: 56, pot: -40 },
};

const travel = (from: number, to = 0) =>
  ({ '--chip-from': `${from}px`, '--chip-to': `${to}px` }) as CSSProperties;

function Chips({
  text,
  className,
  style,
}: {
  text: string;
  className: string;
  style: CSSProperties;
}) {
  return (
    <span
      className={clsx(
        'inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2',
        'text-xs whitespace-nowrap tabular-nums',
        className,
      )}
      style={style}
    >
      <span aria-hidden="true" className="size-3 rounded-full border-2 border-text bg-warning" />
      {text}
    </span>
  );
}

export interface BetSpotProps {
  player: Player;
  side: Side;
  hand: TableHand;
  /** Chips pushed to this player, once the hand is over. */
  won: number;
  over: boolean;
}

export function BetSpot({ player, side, hand, won, over }: BetSpotProps) {
  const { node, sweep } = hand;
  const { seat, pot } = OFFSETS[side];
  const bet = node.committed[player];
  const swept = sweep?.chips[player] ?? 0;
  return (
    <div
      data-testid={`bet-spot-${player}`}
      className="pointer-events-none relative z-10 flex h-6 shrink-0 items-center justify-center"
    >
      {sweep && swept > 0 && (
        <span aria-hidden="true" className="absolute">
          <Chips
            key={sweep.id}
            text={fmtBb(swept)}
            className="motion-sweep"
            style={travel(sweep.actor === player ? seat : 0, pot)}
          />
        </span>
      )}
      {!over && bet > 0 && (
        <Chips
          key={`${node.street}:${bet}`}
          text={fmtBb(bet)}
          className="motion-chip"
          style={travel(seat)}
        />
      )}
      {over && won > 0 && (
        <Chips
          key="won"
          text={`Wins ${fmtBb(won)}`}
          className="motion-award border-positive font-semibold"
          // After the last bets are in and, at a showdown, the board has run out.
          style={{ ...travel(pot), ...motionDelay(node.terminal?.kind === 'showdown' ? 1.8 : 1) }}
        />
      )}
    </div>
  );
}
