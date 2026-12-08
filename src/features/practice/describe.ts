import type { HandValueClass, Street } from '@/core';
import { fmtBb } from '@/lib';
import type { NodeState } from '@/solutions';
import type { TableHand } from './hand';
import { outcomeOf } from './outcome';

export const STREET_NAMES: Readonly<Record<Street, string>> = {
  preflop: 'Preflop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
};

const HAND_NAMES: Readonly<Record<HandValueClass, string>> = {
  'straight-flush': 'a straight flush',
  quads: 'four of a kind',
  'full-house': 'a full house',
  flush: 'a flush',
  straight: 'a straight',
  trips: 'three of a kind',
  'two-pair': 'two pair',
  pair: 'one pair',
  'high-card': 'high card',
};

const signed = (bb: number): string => `${bb > 0.005 ? '+' : ''}${fmtBb(bb)}bb`;

/** One line on how a finished hand ended: who won, how many chips, and what it meant for the hero. */
export function describeResult(hand: TableHand): string {
  const outcome = outcomeOf(hand);
  if (!outcome) return `${STREET_NAMES[hand.startStreet]} complete.`;
  const { kind, winner, won, heroNet, handClass } = outcome;
  const net = `(your net ${signed(heroNet)})`;
  const hands = handClass ? HAND_NAMES[handClass] : '';
  if (winner === null) {
    return `Showdown: split pot with ${hands}, ${fmtBb(won[hand.heroSeat])}bb each ${net}.`;
  }
  const heroWins = winner === hand.heroSeat;
  const taken = `${heroWins ? 'Hero wins' : 'Villain wins'} ${fmtBb(won[winner])}bb`;
  if (kind === 'showdown') return `Showdown: ${taken} with ${hands} ${net}.`;
  return `${heroWins ? 'Villain folds' : 'You fold'}. ${taken} ${net}.`;
}

/** The street of the cards on the table; a node awaiting a board already names the next one. */
export const shownStreet = ({ street, board }: NodeState): Street =>
  board.length === 0
    ? 'preflop'
    : board.length === 3
      ? 'flop'
      : board.length === 4
        ? 'turn'
        : street;
