/*
 * Postflop table rows merge combos that differ only in suits which cannot make a flush or flush draw
 * on the board. A suit matters to a combo when it holds two of it and the board shows three, or two
 * with a card still to come; every other card counts by rank alone.
 */
import { RANKS, SUITS } from '@/core';
import type { Board, Card, Hand, Rank, Suit } from '@/core';

/** Which suits could give a two-card holding a flush or a flush draw. */
export function liveSuits(board: Board): readonly boolean[] {
  return SUITS.map((suit) => {
    const count = board.filter((card) => card[1] === suit).length;
    return count >= 3 || (count === 2 && board.length < 5);
  });
}

/* Rank and suit tag of one card packed into 0..64: tag 0 is "any suit", else suit + 1. */
const CARD_VALUES = 65;

/**
 * A numeric group key for combos on this (flop or later) board. It is never finer than the
 * suit-isomorphism key: no relabelling that preserves a board can exchange two live suits.
 */
export function createLooseKey(board: Board): (hand: Hand) => number {
  const live = liveSuits(board);
  const ranks = [0, 0, 0, 0];
  const suits = [0, 0, 0, 0];
  const held = [0, 0, 0, 0];
  const values = [0, 0, 0, 0];

  // Scratch arrays and plain loops: this runs for every combo of a postflop range.
  return (hand) => {
    held.fill(0);
    for (let i = 0; i < 4; i++) {
      const card = hand[i] as Card;
      const suit = SUITS.indexOf(card[1] as Suit);
      ranks[i] = RANKS.indexOf(card[0] as Rank);
      suits[i] = suit;
      held[suit] = (held[suit] as number) + 1;
    }
    for (let i = 0; i < 4; i++) {
      const suit = suits[i] as number;
      const tag = live[suit] && (held[suit] as number) >= 2 ? suit + 1 : 0;
      values[i] = (ranks[i] as number) * 5 + tag;
    }
    values.sort((a, b) => b - a);
    let key = 0;
    for (let i = 0; i < 4; i++) key = key * CARD_VALUES + (values[i] as number);
    return key;
  };
}
