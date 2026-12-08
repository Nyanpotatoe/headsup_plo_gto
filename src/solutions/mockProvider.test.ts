// jsdom has no Worker, so these also exercise the in-process fallback behind createDefaultProvider.
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_SELECTION, parseHand } from '@/core';
import { buildInSlices, eachInSlices, filterInSlices } from './chunked';
import { createDefaultProvider } from './index';
import { Lru } from './lru';
import { createMockProvider } from './mockProvider';
import { getModel } from './models/registry';
import { SPOTS } from './spots';

vi.setConfig({ testTimeout: 60_000 });

const FLOP = ['r100', 'c', 'board:Ks7d2c'];

describe('mock provider', () => {
  // Pinned to the uniform model: these test the plumbing against frequencies that are easy to state.
  const provider = createMockProvider({ modelId: 'uniform' });

  it('is the default provider', () => {
    expect(createDefaultProvider().id).toBe('mock');
  });

  it('lists spots and walks the tree', async () => {
    expect(await provider.listSpots()).toBe(SPOTS);
    expect((await provider.getNode('hu-100', FLOP)).toAct).toBe('BB');
    await expect(provider.getNode('nope', [])).rejects.toThrow('unknown spot');
    await expect(provider.getStrategy('hu-100', ['zz'])).rejects.toThrow('invalid path');
  });

  it('rejects an unknown model up front', () => {
    expect(() => createMockProvider({ modelId: 'nope' })).toThrow('unknown strategy model');
    expect(getModel('uniform').id).toBe('uniform');
  });

  it('serves and caches a node strategy', async () => {
    const first = await provider.getStrategy('hu-100', FLOP);
    expect(first.hands).toHaveLength(211_876);
    expect(first.summary.freqs).toEqual([0.25, 0.25, 0.25, 0.25].map((f) => expect.closeTo(f, 9)));
    expect(first.summary.ev).toBe(0);
    expect(await provider.getStrategy('hu-100', [...FLOP])).toBe(first);
    expect(await provider.getStrategy('hu-100', FLOP, { channel: 'x' })).toBe(first);
  });

  it('filters by spec in the engine and by function on this thread', async () => {
    const query = { filterSpec: { containsCards: ['As', 'Ah'] as const }, limit: 4 };
    const bySpec = await provider.getStrategy('hu-100', FLOP, query);
    expect(bySpec.hands).toHaveLength(4);
    // The BB's preflop call, a third of the time under the uniform model.
    expect(bySpec.summary.totalCombos).toBeCloseTo(211_876 / 3);
    const byFunction = await provider.getStrategy('hu-100', FLOP, {
      handFilter: (h) => h.includes('As') && h.includes('Ah'),
    });
    expect(byFunction.hands).toHaveLength(1081);
    expect(byFunction.hands.slice(0, 4)).toEqual(bySpec.hands);
  });

  it('serves the matrix, single hands and ranges', async () => {
    const matrix = await provider.getMatrix('hu-100', FLOP, { ...EMPTY_SELECTION, cell: 'AA' });
    expect(matrix.totalCombos).toBeCloseTo(211_876 / 3);
    expect(matrix.cells.AA?.combos).toBeGreaterThan(0);
    const hand = await provider.getHandStrategy('hu-100', [], parseHand('2c3d4h5s'));
    expect(hand?.hand).toEqual(['5s', '4h', '3d', '2c']);
    const range = await provider.getRange('hu-100', ['r100'], 'SB');
    expect(range).toHaveLength(270_725);
    expect(range[0]?.weight).toBeCloseTo(1 / 3, 12);
  });
});

describe('slicing', () => {
  it('yields between slices without losing items', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 5));
    const seen: number[] = [];
    await eachInSlices(2000, (i) => seen.push(i));
    expect(seen).toHaveLength(2000);
    expect(await buildInSlices(3, (i) => i * 2)).toEqual([0, 2, 4]);
    expect(await filterInSlices([1, 2, 3], (x) => x > 1)).toEqual([2, 3]);
    clock.mockRestore();
  });
});

describe('Lru', () => {
  it('evicts the least recently used by count and by cost', () => {
    const byCount = new Lru<number>(2);
    byCount.set('a', 1);
    byCount.set('b', 2);
    byCount.get('a');
    byCount.set('c', 3);
    expect([byCount.get('a'), byCount.get('b'), byCount.get('c')]).toEqual([1, undefined, 3]);

    const byCost = new Lru<number>(10, 5);
    byCost.set('a', 1, 3);
    byCost.set('a', 1, 2);
    byCost.set('b', 2, 3);
    expect(byCost.size).toBe(2);
    byCost.set('huge', 3, 50);
    expect(byCost.size).toBe(1);
    expect(byCost.get('huge')).toBe(3);
  });
});
