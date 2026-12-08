import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib';
import { fullDeck, iterCombinations, parseCards, parseHand, removeDead } from './cards';
import { equityVsHand, equityVsRange } from './equity';
import { evaluate5 } from './evaluator';
import type { Card, Hand, WeightedHand } from './types';

const versus = (hero: string, villain: string, board = '', opts = {}) =>
  equityVsHand(parseHand(hero), parseHand(villain), parseCards(board), opts);

const weighted = (hand: string, weight = 1): WeightedHand => ({ hand: parseHand(hand), weight });

/** Independent reference: every runout, every 2+3 subset, through evaluate5. */
function bruteForce(hero: string, villain: string, board: string) {
  const dealt = parseCards(board);
  const deck = removeDead(fullDeck(), parseCards(hero + villain + board));
  const best = (hand: Hand, full: Card[]) => {
    let top = 0;
    for (const two of iterCombinations(hand, 2)) {
      for (const three of iterCombinations(full, 3)) {
        top = Math.max(top, evaluate5([...two, ...three]));
      }
    }
    return top;
  };
  let score = 0;
  let samples = 0;
  for (const runout of iterCombinations(deck, 5 - dealt.length)) {
    const full = [...dealt, ...runout];
    const difference = best(parseHand(hero), full) - best(parseHand(villain), full);
    score += difference > 0 ? 1 : difference === 0 ? 0.5 : 0;
    samples++;
  }
  return { equity: score / samples, samples };
}

describe('equityVsHand', () => {
  it('counts the river outs of a flush draw against a set', () => {
    // Villain wins only on the 7 spades that do not pair the board.
    const result = versus('KhKd5c5d', 'AsQs7c7d', 'Ks8s3d2h');
    expect(result).toEqual({ win: 33 / 40, tie: 0, equity: 33 / 40, samples: 40 });
  });

  it.each([
    ['AsAhKd7c', 'JsTs9h8h', 'Qc7d2s'],
    ['AsKs2d3d', 'AhKh2c3c', 'QdJc4h'],
    ['QsQh8d7d', 'AcKc5h4h', '6c5s2h9d'],
  ])('enumerates %s against %s on %s exactly', (hero, villain, board) => {
    const expected = bruteForce(hero, villain, board);
    const result = versus(hero, villain, board);
    expect(result.samples).toBe(expected.samples);
    expect(result.equity).toBeCloseTo(expected.equity, 12);
    expect(result.equity).toBeCloseTo(result.win + result.tie / 2, 12);
  });

  it('visits 820 flop runouts and one river', () => {
    expect(versus('AsAhKd7c', 'JsTs9h8h', 'Qc7d2s').samples).toBe(820);
    expect(versus('AsAhKd7c', 'JsTs9h8h', 'Qc7d2s3c4c').samples).toBe(1);
  });

  it('is 1 for a hand that cannot lose', () => {
    expect(versus('AsKs2d3d', '9s8s7h7d', 'QsJsTs')).toMatchObject({ equity: 1, win: 1 });
  });

  it('splits identical hands', () => {
    expect(versus('AsKs2d3d', 'AhKh2c3c', '').equity).toBeCloseTo(0.5, 2);
    expect(versus('AsKs2d3d', 'AhKh2c3c', 'QsQhQdQc7s')).toMatchObject({ tie: 1, equity: 0.5 });
  });

  it('samples preflop deterministically by seed', () => {
    const first = versus('AsAhKsKh', 'JdTd9c8c', '', { seed: 7, iterations: 2000 });
    expect(versus('AsAhKsKh', 'JdTd9c8c', '', { seed: 7, iterations: 2000 })).toEqual(first);
    expect(versus('AsAhKsKh', 'JdTd9c8c', '', { seed: 8, iterations: 2000 })).not.toEqual(first);
    expect(first.samples).toBe(2000);
    expect(versus('AsAhKsKh', 'JdTd9c8c').samples).toBe(20_000);
  });

  it('rejects bad input', () => {
    expect(() => versus('AsAhKsKh', 'AsTd9c8c')).toThrow(/duplicate card/);
    expect(() => versus('AsAhKsKh', 'JdTd9c8c', '2c3c')).toThrow(/board must have/);
    expect(() => versus('AsAhKsKh', 'JdTd9c8c', '', { iterations: 0 })).toThrow(/iterations/);
  });
});

describe('equityVsRange', () => {
  const equity = (hero: string, range: WeightedHand[], board = '', opts = {}) =>
    equityVsRange(parseHand(hero), range, parseCards(board), opts);

  it('puts double-suited AAKK at about 70% against a random hand', () => {
    const rng = createRng('random-range');
    const range = Array.from({ length: 20_000 }, (): WeightedHand => {
      const deck = fullDeck();
      const hand = Array.from({ length: 4 }, () => deck.splice(rng.int(deck.length), 1)).flat();
      return { hand: hand as unknown as Hand, weight: 1 };
    });
    const result = equity('AsAhKsKh', range, '', { iterations: 40_000 });
    expect(result.equity).toBeGreaterThan(0.68);
    expect(result.equity).toBeLessThan(0.72);
  });

  it('agrees with exact enumeration against a single hand', () => {
    const exact = versus('AsAhKd7c', 'JsTs9h8h', 'Qc7d2s').equity;
    const sampled = equity('AsAhKd7c', [weighted('JsTs9h8h')], 'Qc7d2s', { iterations: 20_000 });
    expect(sampled.equity).toBeCloseTo(exact, 1);
    expect(Math.abs(sampled.equity - exact)).toBeLessThan(0.015);
  });

  it('samples villains by weight', () => {
    // On this river hero beats the first villain and loses to the second.
    const board = 'Ks8s3d2h9s';
    const range = [weighted('AdQd7c7h', 3), weighted('AsQs4c4h', 1)];
    expect(equity('KhKd5c5d', range, board).equity).toBeCloseTo(0.75, 1);
    expect(equity('KhKd5c5d', [range[0]!, weighted('AsQs4c4h', 0)], board).equity).toBe(1);
  });

  it('skips hands that collide with hero or board', () => {
    const range = [weighted('KhAcQc2c', 100), weighted('Ks4c4h5h', 100), weighted('AdQd7c7h')];
    expect(equity('KhKd5c5d', range, 'Ks8s3d2h9c').equity).toBe(1);
  });

  it('is deterministic by seed and defaults to 10k samples', () => {
    const range = [weighted('JsTs9h8h'), weighted('QcQd7h6h')];
    const first = equity('AsAhKd7c', range);
    expect(first.samples).toBe(10_000);
    expect(equity('AsAhKd7c', range)).toEqual(first);
    expect(equity('AsAhKd7c', range, '', { seed: 99 })).not.toEqual(first);
  });

  it('rejects empty and invalid ranges', () => {
    expect(() => equity('AsAhKd7c', [])).toThrow(/no hand/);
    expect(() => equity('AsAhKd7c', [weighted('AsTs9h8h')])).toThrow(/no hand/);
    expect(() => equity('AsAhKd7c', [weighted('JsTs9h8h', -1)])).toThrow(/invalid range weight/);
  });
});
