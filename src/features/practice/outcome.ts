/* Who takes the pot of a hand that ended in a fold or a showdown. */
import { evaluateOmaha, handValueClass } from '@/core';
import type { HandValueClass, Player } from '@/core';
import type { TableHand } from './hand';

export interface Outcome {
  kind: 'fold' | 'showdown';
  /** Null when the pot is split. */
  winner: Player | null;
  /** Chips pushed to each player. */
  won: Readonly<Record<Player, number>>;
  /** The hero's result over the whole hand, in bb. */
  heroNet: number;
  /** The best hand at a showdown. */
  handClass: HandValueClass | null;
}

/** Null for a hand that is still running, or stopped at the end of a street. */
export function outcomeOf(hand: TableHand): Outcome | null {
  const { node, heroSeat, hero, villain, startStack } = hand;
  const { terminal, pot, board, stacks } = node;
  if (!terminal) return null;
  const villainSeat: Player = heroSeat === 'SB' ? 'BB' : 'SB';

  let winner: Player | null;
  let handClass: HandValueClass | null = null;
  if (terminal.kind === 'fold') winner = terminal.winner;
  else {
    const mine = evaluateOmaha(hero, board);
    const theirs = evaluateOmaha(villain, board);
    winner = mine === theirs ? null : mine > theirs ? heroSeat : villainSeat;
    handClass = handValueClass(Math.max(mine, theirs));
  }
  const share = (player: Player) => (winner === null ? pot / 2 : winner === player ? pot : 0);
  const won = { SB: share('SB'), BB: share('BB') };
  return {
    kind: terminal.kind,
    winner,
    won,
    heroNet: won[heroSeat] - (startStack - stacks[heroSeat]),
    handClass,
  };
}
