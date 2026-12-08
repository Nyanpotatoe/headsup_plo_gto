import type { Rank, Suit } from '@/core';

/** The trailing U+FE0E asks for the text glyph, so Windows does not swap in an emoji. */
export const SUIT_GLYPHS: Readonly<Record<Suit, string>> = {
  s: '♠︎',
  h: '♥︎',
  d: '♦︎',
  c: '♣︎',
};

export const SUIT_NAMES: Readonly<Record<Suit, string>> = {
  s: 'spades',
  h: 'hearts',
  d: 'diamonds',
  c: 'clubs',
};

/** Display order for suit pickers. */
export const SUIT_ORDER: readonly Suit[] = ['s', 'h', 'd', 'c'];

export const suitColor = (suit: Suit): string => `var(--color-suit-${suit})`;

const RANK_NAMES: Readonly<Record<Rank, string>> = {
  A: 'Ace',
  K: 'King',
  Q: 'Queen',
  J: 'Jack',
  T: 'Ten',
  '9': 'Nine',
  '8': 'Eight',
  '7': 'Seven',
  '6': 'Six',
  '5': 'Five',
  '4': 'Four',
  '3': 'Three',
  '2': 'Two',
};

export const cardName = (rank: Rank, suit: Suit): string =>
  `${RANK_NAMES[rank]} of ${SUIT_NAMES[suit]}`;
