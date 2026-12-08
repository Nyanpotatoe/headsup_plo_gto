import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib';
import { SUITS, fullDeck, parseCards, parseHand } from './cards';
import { canonicalHand, preflopClasses } from './canonical';
import type { Card, Hand, Suit } from './types';

const key = (hand: string, board = '') => canonicalHand(parseHand(hand), parseCards(board));

const permutations = (items: readonly Suit[]): Suit[][] =>
  items.length === 0
    ? [[]]
    : items.flatMap((first) =>
        permutations(items.filter((s) => s !== first)).map((rest) => [first, ...rest]),
      );

const swapSuits = (cards: readonly Card[], to: readonly Suit[]): Card[] =>
  cards.map((card) => `${card[0]}${to[SUITS.indexOf(card[1] as Suit)]}` as Card);

describe('canonicalHand without a board', () => {
  it('sorts by rank and relabels suits s, h, d, c by first appearance', () => {
    expect(key('QdKcAcAd')).toBe('AsAhKsQh');
    expect(key('2c3c4c5c')).toBe('5s4s3s2s');
    expect(key('AcKdQhJs')).toBe('AsKhQdJc');
  });

  it('matches isomorphs even when equal ranks hide the first suit', () => {
    expect(key('AsAhKhQd')).toBe(key('AsAhKsQd'));
    expect(key('AsAhKsQd')).toBe('AsAhKsQd');
    expect(key('7c7d2d2h')).toBe(key('7s7h2s2d'));
  });

  it('separates non-isomorphs', () => {
    expect(key('AsAhKsKh')).not.toBe(key('AsAhKsKd'));
    expect(key('AsKsQhJh')).not.toBe(key('AsKhQsJh'));
    expect(key('AsKsQsJh')).not.toBe(key('AsKsQhJh'));
  });

  it('ignores input order and suit names', () => {
    const rng = createRng('canonical');
    for (let n = 0; n < 200; n++) {
      const deck = fullDeck();
      const cards = Array.from({ length: 4 }, () => deck.splice(rng.int(deck.length), 1)).flat();
      const expected = canonicalHand(cards as unknown as Hand);
      for (const to of permutations(SUITS)) {
        const swapped = swapSuits(cards, to).reverse() as unknown as Hand;
        expect(canonicalHand(swapped)).toBe(expected);
      }
    }
  });
});

describe('canonicalHand with a board', () => {
  it('fixes board suits first', () => {
    expect(key('AhKh7c2d', 'Qh8s3c')).not.toBe(key('AsKs7c2d', 'Qh8s3c'));
    expect(key('AsKsJhTh', 'Qs7h2d')).toBe('AsKsJhTh|Qs7h2d');
  });

  it('matches true isomorphs', () => {
    expect(key('AhKh7c2d', 'Qh8s3c')).toBe(key('AdKd7s2c', 'Qd8h3s'));
    expect(key('AhKh7c2d', 'Qh8s3c')).toBe(key('2dKhAh7c', '3cQh8s'));
  });

  it('breaks ties between board suits using the hand', () => {
    expect(key('As2c3c4d', 'KsKh7d')).toBe(key('Ah2c3c4d', 'KsKh7d'));
    expect(key('As2c3c4d', 'KsKh7d')).toMatch(/^As.*\|KsKh7d$/);
  });

  it('keeps streets apart', () => {
    expect(key('AsQd4c3c', 'KsKh2d9c')).not.toBe(key('AsQd4c3c', 'Ks9c2dKh'));
    expect(key('AsQd4c3c', 'Ks7h2d9s8h')).not.toBe(key('AsQd4c3c', 'Ks7h2d8h9s'));
    expect(key('AsQd4c3c', 'Ks7h2d9s')).toBe(key('AsQd4c3c', '2d7hKs9s'));
  });

  it('is invariant under every suit permutation', () => {
    const rng = createRng('canonical-board');
    for (let n = 0; n < 100; n++) {
      const deck = fullDeck();
      const cards = Array.from({ length: 9 }, () => deck.splice(rng.int(deck.length), 1)).flat();
      const length = 3 + rng.int(3);
      const hand = cards.slice(5) as unknown as Hand;
      const board = cards.slice(0, length);
      const expected = canonicalHand(hand, board);
      for (const to of permutations(SUITS)) {
        const swapped = swapSuits(hand, to) as unknown as Hand;
        expect(canonicalHand(swapped, swapSuits(board, to))).toBe(expected);
      }
    }
  });

  it('rejects bad boards and duplicate cards', () => {
    expect(() => key('AsKsQsJs', '2c3c')).toThrow(/board must have/);
    expect(() => key('AsKsQsJs', 'As3c4c')).toThrow(/duplicate card/);
  });
});

describe('preflopClasses', () => {
  it('covers all 270,725 combos in 16,432 classes', () => {
    const all = preflopClasses();
    expect(all).toHaveLength(16432);
    expect(new Set(all.map((c) => c.key)).size).toBe(16432);
    expect(all.reduce((sum, c) => sum + c.combos, 0)).toBe(270725);
    expect(preflopClasses()).toBe(all);
  });

  it('has representatives that spell their own key', () => {
    for (const { key: classKey, representative } of preflopClasses()) {
      expect(canonicalHand(representative)).toBe(classKey);
    }
  });

  it('counts the combos of a class', () => {
    const combos = (hand: string) => preflopClasses().find((c) => c.key === key(hand))?.combos;
    expect(combos('AsAhAdAc')).toBe(1);
    expect(combos('AsKsQsJs')).toBe(4);
    expect(combos('AsAhKsKh')).toBe(6);
    expect(combos('AsKhQdJc')).toBe(24);
  });
});
