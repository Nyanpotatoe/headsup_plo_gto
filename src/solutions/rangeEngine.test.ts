// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_SELECTION,
  MATRIX_CELLS,
  lowPairOf,
  lowPairOptions,
  matchesMatrixSelection,
  matrixCellOf,
  parseHand,
} from '@/core';
import type { MatrixSelection } from '@/core';
import { COMBO_COUNT, handOfCombo } from './combos';
import { createMatrixMatcher } from './matrixIndex';
import type { StrategyModel } from './models/types';
import { MIN_WEIGHT, RangeEngine } from './rangeEngine';
import { getSpot } from './spots';
import type { NodeStrategy } from './types';

/*
 * A lopsided but suit-blind model: the last action gets the hand's strength, except that hands
 * without an ace never take it, so reach weights differ and some hands drop out.
 */
const skewed = vi.hoisted((): StrategyModel => ({
  id: 'skewed',
  decide({ node, hand, features }) {
    const n = node.actions.length;
    const last = hand.some((c) => c[0] === 'A') ? features.strength : 0;
    const freqs = new Array<number>(n).fill((1 - last) / (n - 1));
    freqs[n - 1] = last;
    return { freqs, evs: freqs.map((f) => f * node.pot) };
  },
}));
const broken: StrategyModel = { id: 'broken', decide: () => ({ freqs: [1], evs: [0] }) };
vi.mock('./models/registry', () => ({
  getModel: (id: string) => (id === 'broken' ? broken : skewed),
}));

// Whole ranges are large and coverage instrumentation slows them several times over.
vi.setConfig({ testTimeout: 60_000 });

const spot = getSpot('hu-100');
const engine = new RangeEngine();
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

const FLOP = ['r100', 'c', 'board:Ks7s2d'];
const strategy = (path: string[]) => engine.computeNodeStrategy(spot, path, 'skewed');
const byCards = (s: NodeStrategy) => new Map(s.hands.map((h) => [h.hand.join(''), h]));

function checkInvariants({ node, hands, summary }: NodeStrategy) {
  const n = node.actions.length;
  let worstSum = 0;
  let misshapen = 0;
  let total = 0;
  for (const h of hands) {
    if (h.freqs.length !== n || h.evs.length !== n) misshapen++;
    if (!(h.weight >= MIN_WEIGHT && h.weight <= 1)) misshapen++;
    worstSum = Math.max(worstSum, Math.abs(sum(h.freqs) - 1));
    total += h.weight;
  }
  expect(misshapen).toBe(0);
  expect(worstSum).toBeLessThan(1e-6);
  expect(summary.totalCombos).toBeCloseTo(total, 6);
  expect(sum(summary.freqs)).toBeCloseTo(1, 6);
}

describe('node strategies', () => {
  it('covers every combo at the root', () => {
    const root = strategy([]);
    expect(root.hands).toHaveLength(COMBO_COUNT);
    expect(root.summary.totalCombos).toBe(COMBO_COUNT);
    checkInvariants(root);
  });

  it.each([
    [['r100']],
    [FLOP],
    [[...FLOP, 'x', 'b66']],
    [[...FLOP, 'x', 'x', 'board:3h', 'b100', 'c', 'board:9c']],
  ])('holds the invariants at %j', (path) => {
    const result = strategy(path);
    expect(result.hands.length).toBeGreaterThan(1000);
    expect(result.hands.some((h) => h.hand.some((c) => result.node.board.includes(c)))).toBe(false);
    checkInvariants(result);
  });

  it('weights a child by its parent weight times the frequency taken', () => {
    // BB acts on the flop, checks, SB bets, BB acts again.
    const parent = byCards(strategy(FLOP));
    const child = strategy([...FLOP, 'x', 'b66']);
    const check = strategy(FLOP).node.actions.findIndex((a) => a.id === 'x');
    for (const h of child.hands.filter((_, i) => i % 101 === 0)) {
      const before = parent.get(h.hand.join(''));
      expect(h.weight).toBeCloseTo((before?.weight ?? 0) * (before?.freqs[check] ?? 0), 10);
    }
    // And the flop weight itself is the BB's preflop call of the SB open.
    const preflop = byCards(strategy(['r100']));
    for (const [cards, h] of [...parent].filter((_, i) => i % 101 === 0)) {
      expect(h.weight).toBeCloseTo(preflop.get(cards)?.freqs[1] ?? -1, 10);
    }
  });

  it('drops hands that no longer reach the node', () => {
    const after = strategy(['r100', 'c']);
    expect(after.hands).toEqual([]);
    expect(after.summary).toEqual({ freqs: [], totalCombos: 0, ev: 0 });
    // The SB raised, which this model never does without an ace.
    const raiser = strategy(['r100', 'r100']);
    expect(raiser.hands.every((h) => h.hand.some((c) => c[0] === 'A'))).toBe(true);
  });

  it('applies filterSpec, handFilter and limit without changing the summary', () => {
    const full = strategy(FLOP);
    const some = engine.computeNodeStrategy(spot, FLOP, 'skewed', {
      filterSpec: { containsRanks: 'AA', matrix: { ...EMPTY_SELECTION, cell: 'AA' } },
      handFilter: (h) => h.includes('As'),
      limit: 5,
    });
    expect(some.hands).toHaveLength(5);
    expect(some.hands.every((h) => h.hand[0] === 'As' && h.hand[1]?.[0] === 'A')).toBe(true);
    expect(some.summary).toEqual(full.summary);
    const weighty = engine.computeNodeStrategy(spot, FLOP, 'skewed', {
      filterSpec: { minWeight: 0.3, made: ['no-made-hand', 'set'] },
    });
    expect(weighty.hands.every((h) => h.weight >= 0.3)).toBe(true);
  });

  it('rejects bad paths and bad models', () => {
    expect(() => strategy(['x'])).toThrow('invalid path');
    expect(() => engine.computeNodeStrategy(spot, [], 'broken')).toThrow('must return 3');
  });
});

describe('single hands and ranges', () => {
  it('agrees with the node strategy for any hand', () => {
    const path = [...FLOP, 'x', 'b66'];
    const all = byCards(strategy(path));
    for (const cards of ['AhAd9c8c', 'AsKhQd2c', 'JhTh9d8d', 'Ad7h4h3c']) {
      const one = engine.handStrategy(spot, path, 'skewed', parseHand(cards));
      const listed = all.get(parseHand(cards).join(''));
      if (listed) expect(one).toEqual(listed);
      else expect(one?.weight).toBeLessThan(MIN_WEIGHT);
    }
  });

  it('still answers for a hand that never takes this line', () => {
    const found = engine.handStrategy(spot, ['r100', 'r100'], 'skewed', parseHand('KhKs9d8d'));
    expect(found?.weight).toBe(0);
    expect(sum(found?.freqs ?? [])).toBeCloseTo(1, 9);
  });

  it('has nothing for a dead hand or without a decision', () => {
    const hand = parseHand('Ks9h8d7c');
    expect(engine.handStrategy(spot, FLOP, 'skewed', hand)).toBeNull();
    expect(engine.handStrategy(spot, ['f'], 'skewed', hand)).toBeNull();
  });

  it('gives either player a range, even between streets', () => {
    const both = ['r100', 'c'];
    const sb = engine.playerRange(spot, both, 'skewed', 'SB');
    const bb = engine.playerRange(spot, both, 'skewed', 'BB');
    expect(sb.combos.length).toBeLessThan(COMBO_COUNT);
    expect(bb.combos.length).toBe(COMBO_COUNT);
    expect(engine.playerRange(spot, [], 'skewed', 'BB').weights.every((w) => w === 1)).toBe(true);
    expect(engine.playerRange(spot, FLOP, 'skewed', 'BB').combos.length).toBe(211_876);
  });
});

describe('matrix', () => {
  const selections: MatrixSelection[] = [
    EMPTY_SELECTION,
    { cell: 'AKs', low: null, suits: [null, null, null, null] },
    { cell: 'AKo', low: 'K2', suits: [null, null, null, null] },
    { cell: 'AKs', low: null, suits: ['h', null, 'h', null] },
    { cell: 'KK', low: '72', suits: [null, 's', null, 'c'] },
  ];

  it.each(selections)('matches a brute-force pass over the range for %j', (selection) => {
    const { hands, node } = strategy(FLOP);
    const matrix = engine.matrix(spot, FLOP, 'skewed', selection);
    const grid = hands.filter((h) => matchesMatrixSelection(h.hand, { ...selection, cell: null }));
    expect(Object.keys(matrix.cells).sort()).toEqual([...MATRIX_CELLS].sort());
    expect(matrix.totalCombos).toBeCloseTo(sum(grid.map((h) => h.weight)), 6);
    expect(sum(Object.values(matrix.cells).map((c) => c.combos))).toBeCloseTo(
      matrix.totalCombos,
      6,
    );
    const aces = grid.filter((h) => matrixCellOf(h.hand) === 'AKs');
    const stat = matrix.cells.AKs;
    const combos = sum(aces.map((h) => h.weight));
    expect(stat?.combos).toBeCloseTo(combos, 6);
    expect(stat?.freqs).toHaveLength(node.actions.length);
    if (combos > 0) {
      const first = sum(aces.map((h) => h.weight * (h.freqs[0] ?? 0))) / combos;
      expect(stat?.freqs[0]).toBeCloseTo(first, 8);
    }
    const { cell } = selection;
    if (cell === null) {
      expect(matrix.lowPairs).toEqual([]);
      return;
    }
    expect(matrix.lowPairs.map((g) => g.key)).toEqual(lowPairOptions(cell));
    const inCell = hands.filter((h) => matchesMatrixSelection(h.hand, { ...selection, low: null }));
    for (const low of matrix.lowPairs) {
      const expected = inCell.filter((h) => lowPairOf(h.hand) === low.key);
      expect(low.combos).toBeCloseTo(sum(expected.map((h) => h.weight)), 6);
    }
  });

  it('is all zeros without a decision', () => {
    const matrix = engine.matrix(spot, ['f'], 'skewed', { ...EMPTY_SELECTION, cell: 'AA' });
    expect(matrix.totalCombos).toBe(0);
    expect(matrix.cells.AA).toEqual({ key: 'AA', combos: 0, freqs: [], ev: 0 });
    expect(matrix.lowPairs).toHaveLength(lowPairOptions('AA').length);
  });

  it('matches suits exactly like core does', () => {
    const selection: MatrixSelection = { cell: null, low: null, suits: ['s', 'h', null, 's'] };
    const matches = createMatrixMatcher(selection);
    let disagreements = 0;
    for (let id = 0; id < COMBO_COUNT; id += 3) {
      if (matches(id) !== matchesMatrixSelection(handOfCombo(id), selection)) disagreements++;
    }
    expect(disagreements).toBe(0);
  });
});
