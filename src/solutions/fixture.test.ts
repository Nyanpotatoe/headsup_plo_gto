import { describe, expect, it } from 'vitest';
import { EMPTY_SELECTION, MATRIX_CELLS, lowPairOptions, parseHand } from '@/core';
import { createFixtureProvider } from './fixture';
import { boardStep, isBoardStep } from './types';

const provider = createFixtureProvider();
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe.each([[[]], [['r100']]])('decision node %j', (path: string[]) => {
  it('satisfies the strategy invariants', async () => {
    const { node, hands, summary } = await provider.getStrategy('fixture', path);
    expect(node.toAct).not.toBeNull();
    expect(hands.length).toBeGreaterThan(15);
    for (const h of hands) {
      expect(h.freqs).toHaveLength(node.actions.length);
      expect(h.evs).toHaveLength(node.actions.length);
      expect(sum(h.freqs)).toBeCloseTo(1, 9);
      expect(h.weight).toBeGreaterThan(0);
      expect(h.weight).toBeLessThanOrEqual(1);
      expect(h.freqs.indexOf(Math.max(...h.freqs))).toBe(h.evs.indexOf(Math.max(...h.evs)));
    }
    expect(sum(summary.freqs)).toBeCloseTo(1, 9);
    expect(summary.totalCombos).toBeCloseTo(sum(hands.map((h) => h.weight)), 9);
  });

  it('aggregates a matrix that adds up to the range', async () => {
    const { summary } = await provider.getStrategy('fixture', path);
    const matrix = await provider.getMatrix('fixture', path, EMPTY_SELECTION);
    expect(Object.keys(matrix.cells)).toHaveLength(MATRIX_CELLS.length);
    expect(sum(Object.values(matrix.cells).map((c) => c.combos))).toBeCloseTo(summary.totalCombos);
    expect(matrix.totalCombos).toBeCloseTo(summary.totalCombos);
    expect(matrix.lowPairs).toEqual([]);
    expect(matrix.cells['32o']).toMatchObject({ combos: 0, ev: 0 });
  });
});

describe('matrix selection', () => {
  it('lists every low pair under the cell without narrowing the grid to that cell', async () => {
    const matrix = await provider.getMatrix('fixture', [], { ...EMPTY_SELECTION, cell: 'AKs' });
    expect(matrix.lowPairs.map((g) => g.key)).toEqual(lowPairOptions('AKs'));
    expect(sum(matrix.lowPairs.map((g) => g.combos))).toBe(matrix.cells.AKs?.combos);
    expect(matrix.cells.AA?.combos).toBeGreaterThan(0);
  });

  it('narrows cells by low pair, but not the dropdown', async () => {
    const matrix = await provider.getMatrix('fixture', [], {
      ...EMPTY_SELECTION,
      cell: 'AKo',
      low: '72',
    });
    expect(matrix.cells.AKo?.combos).toBe(1);
    expect(matrix.cells.AA?.combos).toBe(1);
    expect(matrix.cells.KK?.combos).toBe(0);
    expect(matrix.lowPairs.find((g) => g.key === '83')?.combos).toBe(1);
  });

  it('narrows cells and low pairs by suits', async () => {
    const matrix = await provider.getMatrix('fixture', [], {
      cell: 'AKs',
      low: null,
      suits: ['h', null, null, null],
    });
    expect(matrix.totalCombos).toBeLessThan(20);
    expect(matrix.cells.AKs?.combos).toBe(0);
  });
});

describe('queries', () => {
  it('filters and limits hands while summarising the full range', async () => {
    const all = await provider.getStrategy('fixture', []);
    const some = await provider.getStrategy('fixture', [], {
      handFilter: (h) => h.some((c) => c.startsWith('A')),
      limit: 3,
    });
    expect(some.hands).toHaveLength(3);
    expect(some.summary).toEqual(all.summary);
  });

  it('looks up a hand regardless of card order', async () => {
    const found = await provider.getHandStrategy('fixture', [], parseHand('KhAhKsAs'));
    expect(found?.freqs).toEqual([0, 0, 1]);
    expect(await provider.getHandStrategy('fixture', [], parseHand('2s3s4s5s'))).toBeNull();
  });

  it('weights ranges by the player’s own actions', async () => {
    const before = await provider.getRange('fixture', ['r100'], 'BB');
    expect(before.every((e) => e.weight === 1)).toBe(true);
    const raiser = await provider.getRange('fixture', ['r100'], 'SB');
    expect(raiser.length).toBeLessThan(before.length);
    const caller = await provider.getRange('fixture', ['r100', 'c'], 'BB');
    expect(caller.find((e) => e.hand.join('') === 'AsKh7s2d')?.weight).toBe(0.85);
  });
});

describe('tree', () => {
  it('exposes one spot and ends the hand on folds', async () => {
    expect((await provider.listSpots()).map((s) => s.id)).toEqual(['fixture']);
    expect((await provider.getNode('fixture', ['f'])).terminal).toEqual({
      kind: 'fold',
      winner: 'BB',
    });
    const folded = await provider.getStrategy('fixture', ['r100', 'f']);
    expect(folded.hands).toEqual([]);
    expect(folded.node.actions).toEqual([]);
    expect((await provider.getNode('fixture', ['r100', 'c'])).awaitingBoard).toBe(true);
  });

  it('rejects unknown spots and paths', async () => {
    await expect(provider.getNode('nope', [])).rejects.toThrow('unknown spot');
    await expect(provider.getNode('fixture', ['c'])).rejects.toThrow('path not in fixture');
  });

  it('builds board steps', () => {
    expect(boardStep(['Ks', '7d', '2c'])).toBe('board:Ks7d2c');
    expect(isBoardStep('board:Ks')).toBe(true);
    expect(isBoardStep('c')).toBe(false);
  });
});
