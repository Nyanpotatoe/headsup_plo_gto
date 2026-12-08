import { describe, expect, it } from 'vitest';
import { EMPTY_SELECTION, type MatrixSelection } from '@/core';
import {
  applyPreset,
  impossibleSuits,
  sanitizeSelection,
  selectionPossible,
} from './suitSelection';

const select = (patch: Partial<MatrixSelection>): MatrixSelection => ({
  ...EMPTY_SELECTION,
  ...patch,
});
const possible = (patch: Partial<MatrixSelection>) => selectionPossible(select(patch));

describe('impossibleSuits', () => {
  it('restricts nothing on an empty selection', () => {
    expect(impossibleSuits(select({ suits: ['s', 's', 's', 's'] }))).toEqual([[], [], [], []]);
  });

  it('ties card 2 to card 1 in a suited cell, but not when merged', () => {
    const suited = select({ cell: 'AKs', suits: ['s', null, null, null] });
    expect(impossibleSuits(suited)[1]).toEqual(['h', 'd', 'c']);
    expect(impossibleSuits({ ...suited, merged: true })[1]).toEqual([]);
  });

  it('forbids a duplicate card', () => {
    const aces = select({ cell: 'AA', suits: ['s', null, null, null] });
    expect(impossibleSuits(aces)[1]).toEqual(['s']);
    const lows = select({ cell: 'AKo', low: 'QQ', suits: [null, null, 's', null] });
    expect(impossibleSuits(lows)[3]).toContain('s');
  });

  it('honors the pattern, with or without a cell', () => {
    const rainbow = select({ pattern: 'rainbow', suits: ['s', null, null, null] });
    expect(impossibleSuits(rainbow)[1]).toEqual(['s']);
    const mono = select({ cell: 'AKs', pattern: 'monotone', suits: ['h', null, null, null] });
    expect(impossibleSuits(mono)[3]).toEqual(['s', 'd', 'c']);
  });
});

describe('selectionPossible', () => {
  it('rules out patterns the cell cannot hold', () => {
    expect(possible({ cell: 'AKo', pattern: 'monotone' })).toBe(false);
    expect(possible({ cell: 'AA', pattern: 'monotone' })).toBe(false);
    expect(possible({ cell: 'AKs', pattern: 'rainbow' })).toBe(false);
    expect(possible({ cell: 'AKs', pattern: 'monotone' })).toBe(true);
  });

  it('allows either half when merged', () => {
    expect(possible({ cell: 'AKo', merged: true, pattern: 'monotone' })).toBe(true);
    expect(possible({ cell: 'AKs', merged: true, pattern: 'rainbow' })).toBe(true);
  });

  it('rejects a low pair that does not belong under the cell', () => {
    expect(possible({ cell: 'QJs', low: 'AK' })).toBe(false);
  });
});

describe('applyPreset', () => {
  it('sets the pattern and clears per-position suits; Any clears both', () => {
    const start = select({ cell: 'AKs', merged: true, suits: ['s', null, null, null] });
    expect(applyPreset(start, 'double-suited')).toMatchObject({
      cell: 'AKs',
      merged: true,
      suits: [null, null, null, null],
      pattern: 'double-suited',
    });
    expect(applyPreset({ ...start, pattern: 'rainbow' }, 'any')).toMatchObject({
      suits: [null, null, null, null],
      pattern: null,
    });
  });
});

describe('sanitizeSelection', () => {
  it('returns valid selections untouched', () => {
    const valid = select({ cell: 'AKs', pattern: 'monotone' });
    expect(sanitizeSelection(valid)).toBe(valid);
  });

  it('drops suits first and keeps a pattern that still fits', () => {
    const result = sanitizeSelection(
      select({ cell: 'AKs', pattern: 'double-suited', suits: ['s', 'h', null, null] }),
    );
    expect(result).toMatchObject({ pattern: 'double-suited', suits: [null, null, null, null] });
  });

  it('drops an impossible pattern, e.g. after unmerging', () => {
    expect(sanitizeSelection(select({ cell: 'AKo', pattern: 'monotone' })).pattern).toBeNull();
  });

  it('drops a low pair that no longer belongs under the cell', () => {
    expect(sanitizeSelection(select({ cell: 'QJs', low: 'AK' })).low).toBeNull();
  });
});
