import { describe, expect, it } from 'vitest';
import {
  RANKS,
  SUITS,
  combinations,
  formatCards,
  fullDeck,
  isCard,
  iterCombinations,
  parseCard,
  parseCards,
  parseHand,
  rankValue,
  removeDead,
  sortByRankDesc,
} from './cards';

describe('ranks and suits', () => {
  it('are ordered as in the contract', () => {
    expect(RANKS.join('')).toBe('23456789TJQKA');
    expect(SUITS.join('')).toBe('cdhs');
    expect(rankValue('2')).toBe(2);
    expect(rankValue('T')).toBe(10);
    expect(rankValue('A')).toBe(14);
  });
});

describe('parsing', () => {
  it('recognises cards', () => {
    expect(isCard('As')).toBe(true);
    for (const bad of ['as', 'AS', '1s', 'Ax', 'A', 'Ass', '', 7, null]) {
      expect(isCard(bad)).toBe(false);
    }
    expect(parseCard('Td')).toBe('Td');
    expect(() => parseCard('Xx')).toThrow('invalid card');
  });

  it('parses joined and spaced card lists', () => {
    expect(parseCards('AsKd7c')).toEqual(['As', 'Kd', '7c']);
    expect(parseCards(' As  Kd 7c ')).toEqual(['As', 'Kd', '7c']);
    expect(parseCards('')).toEqual([]);
    expect(() => parseCards('AsK')).toThrow();
    expect(() => parseCards('A s')).toThrow();
  });

  it('requires 4 distinct cards for a hand', () => {
    expect(parseHand('AsKsQhJh')).toEqual(['As', 'Ks', 'Qh', 'Jh']);
    expect(() => parseHand('AsKsQh')).toThrow('4 cards');
    expect(() => parseHand('AsKsQhJh2c')).toThrow('4 cards');
    expect(() => parseHand('AsAsQhJh')).toThrow('duplicate');
  });

  it('formats back to a parseable string', () => {
    expect(formatCards(parseCards('As Kd 7c'))).toBe('AsKd7c');
  });
});

describe('deck', () => {
  it('has 52 distinct cards', () => {
    const deck = fullDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck).size).toBe(52);
    expect(deck.every(isCard)).toBe(true);
  });

  it('removes dead cards without mutating', () => {
    const deck = fullDeck();
    const live = removeDead(deck, ['As', 'Kd']);
    expect(live).toHaveLength(50);
    expect(live).not.toContain('As');
    expect(deck).toHaveLength(52);
  });
});

describe('combinations', () => {
  it('enumerates in order', () => {
    expect(combinations(['a', 'b', 'c'], 2)).toEqual([
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
    ]);
    expect(combinations([1, 2], 0)).toEqual([[]]);
    expect(combinations([1, 2], 2)).toEqual([[1, 2]]);
    expect(combinations([1, 2], 3)).toEqual([]);
    expect(() => combinations([1], -1)).toThrow();
  });

  it('counts PLO hands lazily', () => {
    let count = 0;
    for (const combo of iterCombinations(fullDeck(), 4)) count += combo.length / 4;
    expect(count).toBe(270_725);
  });
});

describe('sortByRankDesc', () => {
  it('sorts by rank, then s h d c, without mutating', () => {
    const cards = parseCards('2cAdKhAs');
    expect(sortByRankDesc(cards)).toEqual(['As', 'Ad', 'Kh', '2c']);
    expect(cards).toEqual(['2c', 'Ad', 'Kh', 'As']);
  });
});
