// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_SELECTION, matchesMatrixSelection, matrixCellOf } from '@/core';
import type { MatrixSelection } from '@/core';
import { COMBO_COUNT, handOfCombo } from './combos';
import { createMatrixMatcher } from './matrixIndex';
import { createMockProvider } from './mockProvider';
import { inProcessTransport } from './transport';

vi.setConfig({ testTimeout: 60_000 });

const selections: MatrixSelection[] = [
  { ...EMPTY_SELECTION, cell: 'AKs', merged: true },
  { ...EMPTY_SELECTION, cell: 'AKo', merged: true, low: 'Q2' },
  { ...EMPTY_SELECTION, pattern: 'double-suited' },
  { cell: 'KQo', merged: true, low: null, pattern: 'monotone', suits: [null, null, null, null] },
  { cell: 'AA', low: null, pattern: 'single-suited', suits: ['s', null, null, 's'] },
  { cell: 'AKo', merged: true, low: null, suits: [null, 's', 'h', null] },
  { ...EMPTY_SELECTION, cell: 'AKs', pattern: 'rainbow' },
];

describe('createMatrixMatcher', () => {
  it.each(selections)('agrees with matchesMatrixSelection for %j', (selection) => {
    const matches = createMatrixMatcher(selection);
    let found = 0;
    let disagreements = 0;
    for (let id = 0; id < COMBO_COUNT; id++) {
      const expected = matchesMatrixSelection(handOfCombo(id), selection);
      if (expected) found++;
      if (matches(id) !== expected) disagreements++;
    }
    expect(disagreements).toBe(0);
    // An offsuit-only pattern empties a suited cell.
    expect(found > 0).toBe(!(selection.cell === 'AKs' && selection.pattern === 'rainbow'));
  });
});

describe('merged and pattern through the provider', () => {
  const provider = createMockProvider({ transport: inProcessTransport });
  const cell: MatrixSelection = { ...EMPTY_SELECTION, cell: 'AKs' };

  it('counts both halves of a merged cell in the low pairs, keeping the grid split', async () => {
    const total = (groups: readonly { combos: number }[]) =>
      groups.reduce((sum, g) => sum + g.combos, 0);
    const split = await provider.getMatrix('hu-100', [], cell);
    const merged = await provider.getMatrix('hu-100', [], { ...cell, merged: true });
    const suited = split.cells.AKs?.combos ?? 0;
    const offsuit = split.cells.AKo?.combos ?? 0;
    expect(total(split.lowPairs)).toBe(suited);
    expect(total(merged.lowPairs)).toBe(suited + offsuit);
    expect(merged.cells).toEqual(split.cells);
  });

  it('narrows hands by pattern, and caches each selection separately', async () => {
    const query = (matrix: MatrixSelection) =>
      provider.getStrategy('hu-100', [], { filterSpec: { matrix } });
    const plain = await query(cell);
    const merged = await query({ ...cell, merged: true });
    const rainbow = await query({ ...cell, merged: true, pattern: 'rainbow' });
    expect(merged.hands.length).toBeGreaterThan(plain.hands.length);
    expect(new Set(merged.hands.map((h) => matrixCellOf(h.hand)))).toEqual(new Set(['AKs', 'AKo']));
    expect(rainbow.hands.length).toBeGreaterThan(0);
    expect(rainbow.hands.every((h) => new Set(h.hand.map((c) => c[1])).size === 4)).toBe(true);
  });
});
