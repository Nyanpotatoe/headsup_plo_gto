import type { Player } from '@/core';
import { fmtBb } from '@/lib';
import { BoardCards, Stat } from '@/ui';
import { BetSpot } from './BetSpot';
import { STREET_NAMES, shownStreet } from './describe';
import type { AnimationSpeed } from './drills';
import type { LogEntry, TableHand } from './hand';
import { outcomeOf } from './outcome';
import { Seat } from './Seat';

/** The player's latest action since the last card, which is what sits in front of them. */
function lastActionOf(log: readonly LogEntry[], player: Player) {
  for (const entry of [...log].reverse()) {
    if (entry.kind === 'board') return undefined;
    if (entry.player === player) return entry;
  }
  return undefined;
}

export function Felt({
  hand,
  over,
  motion,
}: {
  hand: TableHand;
  over: boolean;
  motion: AnimationSpeed;
}) {
  const { node, heroSeat, log } = hand;
  const villainSeat: Player = heroSeat === 'SB' ? 'BB' : 'SB';
  const outcome = over ? outcomeOf(hand) : null;
  const seat = (player: Player) => ({
    player,
    stack: node.stacks[player],
    committed: node.committed[player],
    toAct: !over && node.toAct === player,
    folded: node.terminal?.kind === 'fold' && node.terminal.winner !== player,
    lastAction: lastActionOf(log, player),
  });
  const spot = (player: Player) => ({ player, hand, over, won: outcome?.won[player] ?? 0 });
  return (
    <div
      data-motion={motion}
      className="flex min-h-0 flex-1 flex-col overflow-auto rounded-md border border-border bg-surface-2 p-3"
    >
      {/* Auto margins centre the table without clipping its top when the felt is short. */}
      <div className="m-auto flex flex-col items-center gap-2">
        <Seat {...seat(villainSeat)} isHero={false} hand={over ? hand.villain : undefined} />
        <BetSpot {...spot(villainSeat)} side="top" />
        <div className="flex shrink-0 flex-col items-center gap-2">
          <span className="text-xs text-text-muted">{STREET_NAMES[shownStreet(node)]}</span>
          <BoardCards board={node.board} size="lg" animate />
          <Stat label="Pot (bb)" value={fmtBb(node.pot)} />
        </div>
        <BetSpot {...spot(heroSeat)} side="bottom" />
        <Seat {...seat(heroSeat)} isHero hand={hand.hero} />
      </div>
    </div>
  );
}
