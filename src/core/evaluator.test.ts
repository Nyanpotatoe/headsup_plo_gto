import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib';
import { fullDeck, iterCombinations, parseCards, parseHand } from './cards';
import { toCodes } from './codes';
import { evaluate5, evaluateOmaha, evaluateOmahaCodes, handValueClass } from './evaluator';

const five = (s: string) => evaluate5(parseCards(s));
const omaha = (hand: string, board: string) => evaluateOmaha(parseHand(hand), parseCards(board));

describe('evaluate5', () => {
  /* Strictly descending: every adjacent pair checks an ordering or a kicker. */
  const LADDER: readonly [string, string][] = [
    ['AsKsQsJsTs', 'straight-flush'],
    ['6h5h4h3h2h', 'straight-flush'],
    ['5d4d3d2dAd', 'straight-flush'],
    ['AsAhAdAcKs', 'quads'],
    ['AsAhAdAcQs', 'quads'],
    ['2s2h2d2cAs', 'quads'],
    ['AsAhAdKcKs', 'full-house'],
    ['KsKhKdAcAs', 'full-house'],
    ['2s2h2d3c3s', 'full-house'],
    ['AsKsQsJs9s', 'flush'],
    ['AsKsQsJs8s', 'flush'],
    ['7h5h4h3h2h', 'flush'],
    ['AsKhQdJcTs', 'straight'],
    ['6s5h4d3c2s', 'straight'],
    ['5s4h3d2cAs', 'straight'],
    ['AsAhAdKcQs', 'trips'],
    ['AsAhAdKcJs', 'trips'],
    ['2s2h2d4c3s', 'trips'],
    ['AsAhKdKcQs', 'two-pair'],
    ['AsAhKdKcJs', 'two-pair'],
    ['AsAhQdQcKs', 'two-pair'],
    ['KsKhQdQcAs', 'two-pair'],
    ['AsAhKdQcJs', 'pair'],
    ['AsAhKdQcTs', 'pair'],
    ['KsKhAdQcJs', 'pair'],
    ['2s2h5d4c3s', 'pair'],
    ['AsKhQdJc9s', 'high-card'],
    ['AsKhQdJc8s', 'high-card'],
    ['KsQhJdTc8s', 'high-card'],
    ['7s5h4d3c2s', 'high-card'],
  ];

  it.each(LADDER)('%s is a %s', (cards, name) => {
    expect(handValueClass(five(cards))).toBe(name);
  });

  it('orders every category and kicker', () => {
    const values = LADDER.map(([cards]) => five(cards));
    for (let i = 1; i < values.length; i++) {
      expect(values[i - 1], LADDER[i - 1]?.[0]).toBeGreaterThan(values[i] as number);
    }
  });

  it('ties equal hands regardless of suits and order', () => {
    expect(five('AsKhQdJc9s')).toBe(five('9dJhQsKcAd'));
    expect(five('AsKsQsJs9s')).toBe(five('AhKhQhJh9h'));
    expect(five('8s8h5d5c2s')).toBe(five('8d8c5s5h2d'));
  });

  it('does not wrap a straight around the ace', () => {
    expect(handValueClass(five('QsKhAd2c3s'))).toBe('high-card');
  });

  it('rejects the wrong number of cards', () => {
    expect(() => five('AsKsQsJs')).toThrow(/5 cards/);
  });

  it('matches the known category frequencies over all 2,598,960 hands', () => {
    const counts: Record<string, number> = {};
    const distinct = new Set<number>();
    for (const cards of iterCombinations(fullDeck(), 5)) {
      const value = evaluate5(cards);
      distinct.add(value);
      const name = handValueClass(value);
      counts[name] = (counts[name] ?? 0) + 1;
    }
    expect(counts).toEqual({
      'straight-flush': 40,
      quads: 624,
      'full-house': 3744,
      flush: 5108,
      straight: 10200,
      trips: 54912,
      'two-pair': 123552,
      pair: 1098240,
      'high-card': 1302540,
    });
    expect(distinct.size).toBe(7462);
  }, 60_000);
});

describe('evaluateOmaha', () => {
  /* [situation, hand, board, the best five cards worked out by hand] */
  const CASES: readonly [string, string, string, string][] = [
    ['four hearts in hand are no flush', 'AhKhQhJh', '2h7s8d9cKs', 'AhKhKs9c8d'],
    ['one heart in hand is no flush', 'Ah2c3d4s', 'KhQhJh9h7s', 'Ah4sKhQhJh'],
    ['two hearts in hand make the flush', 'Ah2h3d4s', 'KhQhJh9c7s', 'Ah2hKhQhJh'],
    ['four to a straight needs two hole cards', 'Ts2c2d3h', '9s8h7d6c2s', '2c2d2s9s8h'],
    ['four to a straight with two hole cards', 'Ts6h2d2c', '9s8h7dKcAs', 'Ts9s8h7d6h'],
    ['board straight cannot be played', 'AsAh2c2d', '9s8h7d6c5s', 'AsAh9s8h7d'],
    ['trips in hand on a paired board', 'AsAhAd2c', 'KsKh7d4c3s', 'AsAhKsKh7d'],
    ['quads in hand count only twice', 'AsAhAdAc', 'KsQh7d4c2s', 'AsAhKsQh7d'],
    ['pocket pair fills up on board trips', '2s2h9d8c', 'KsKhKd4c3s', 'KsKhKd2s2h'],
    ['board trips play with two kickers', 'As9h5d4c', 'KsKhKd8c2s', 'KsKhKdAs9h'],
    ['quads with one hole card and board trips', 'Ks9h5d4c', 'KhKdKc8c2s', 'KsKhKdKc9h'],
    ['quads with a pocket pair and board pair', '7s7h2d3c', '7d7cAsKhQd', '7s7h7d7cAs'],
    ['board quads cannot all be used', 'As9h5d4c', '7s7h7d7c2s', '7s7h7dAs9h'],
    ['board full house cannot be played', 'As2h3d4c', 'KsKhKd8c8s', 'KsKhKdAs4c'],
    ['wheel with two hole cards', 'As2h9d9c', '3s4h5dKcQs', '5d4h3s2hAs'],
    ['higher straight beats the wheel', 'As2h6d7c', '3s4h5dKcQs', '7c6d5d4h3s'],
    ['steel wheel', 'Ah2h9d9c', '3h4h5hKcQs', '5h4h3h2hAh'],
    ['royal flush', 'AsKsTd9c', 'QsJsTs2h3d', 'AsKsQsJsTs'],
    ['broadway with the ace in hand', 'AsKh2d3c', 'QsJhTd7c7s', 'AsKhQsJhTd'],
    ['set over a straight draw', 'QsQh2d3c', 'Qd9h8s4c2s', 'QsQhQd9h8s'],
    ['two pair from two hole cards', 'KsQh2d3c', 'KdQc7s8h9s', 'KsKdQhQc9s'],
    ['small pocket pair on a double-paired board', '2s2h8d9c', 'AsAhKdKcQs', 'AsAh2s2hKd'],
    ['double-paired board with no help', '4s5h8d9c', 'AsAhKdKcQs', 'AsAhKd9c8d'],
    ['nut flush beats a set', 'As2sKhKd', 'Qs8s5sKc2d', 'AsQs8s5s2s'],
    ['full house beats the flush', 'As2sKhKd', 'Qs8s5sKc5d', 'KhKdKc5s5d'],
    ['kicker comes from the hand', 'AsQh3d4c', 'Ad9h8s6c2s', 'AsAdQh9h8s'],
  ];

  it.each(CASES)('%s', (_name, hand, board, best) => {
    expect(omaha(hand, board)).toBe(five(best));
  });

  it('agrees with brute force over 2+3 subsets on random deals', () => {
    const rng = createRng('omaha-brute-force');
    for (let n = 0; n < 3000; n++) {
      const deck = fullDeck();
      const dealt = Array.from({ length: 9 }, () => deck.splice(rng.int(deck.length), 1)).flat();
      const hand = dealt.slice(0, 4);
      const board = dealt.slice(4);
      let best = 0;
      for (const two of iterCombinations(hand, 2)) {
        for (const three of iterCombinations(board, 3)) {
          best = Math.max(best, evaluate5([...two, ...three]));
        }
      }
      expect(evaluateOmahaCodes(toCodes(hand), toCodes(board))).toBe(best);
    }
  });

  it('requires a 5-card board', () => {
    expect(() => omaha('AsKsQsJs', '2c3c4c5c')).toThrow(/5-card board/);
  });
});

describe('handValueClass', () => {
  it('rejects values outside the category range', () => {
    expect(() => handValueClass(9 << 20)).toThrow(/not a hand value/);
  });
});
