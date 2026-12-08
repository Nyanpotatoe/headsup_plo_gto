// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_SELECTION, parseCards, parseHand } from '@/core';
import type * as Core from '@/core';
import { computeFeatures } from './features';
import { matchesFilter } from './filter';

// Categorization is core's job: stand in for it so these tests only cover how it is used.
const categories = vi.hoisted(() => ({
  preflop: vi.fn<typeof Core.categorizePreflop>(),
  postflop: vi.fn<typeof Core.categorizePostflop>(),
}));
vi.mock('@/core', async (original) => ({
  ...(await original<typeof Core>()),
  categorizePreflop: categories.preflop,
  categorizePostflop: categories.postflop,
}));

const hand = parseHand('AsAdKh2c');
const flop = parseCards('Ks7d2h');

beforeEach(() => {
  categories.preflop.mockReturnValue(['AAxx', 'rainbow']);
  categories.postflop.mockReturnValue({ made: 'two-pair', isNuts: false, draws: ['gutshot'] });
});

describe('matchesFilter', () => {
  it('accepts everything for an empty spec', () => {
    expect(matchesFilter(hand, [], {})).toBe(true);
    expect(matchesFilter(hand, [], { preflopTags: [], containsRanks: '' })).toBe(true);
  });

  it('matches ranks with multiplicity, and exact cards', () => {
    expect(matchesFilter(hand, [], { containsRanks: 'aa' })).toBe(true);
    expect(matchesFilter(hand, [], { containsRanks: 'AKA' })).toBe(true);
    expect(matchesFilter(hand, [], { containsRanks: 'KK' })).toBe(false);
    expect(matchesFilter(hand, [], { containsCards: ['Kh', 'As'] })).toBe(true);
    expect(matchesFilter(hand, [], { containsCards: ['Ks'] })).toBe(false);
  });

  it('matches any listed category, and requires every field', () => {
    expect(matchesFilter(hand, [], { preflopTags: ['monotone', 'AAxx'] })).toBe(true);
    expect(matchesFilter(hand, [], { preflopTags: ['monotone'] })).toBe(false);
    expect(matchesFilter(hand, flop, { made: ['two-pair', 'set'] })).toBe(true);
    expect(matchesFilter(hand, flop, { made: ['two-pair'], draws: ['wrap'] })).toBe(false);
    expect(matchesFilter(hand, flop, { draws: ['gutshot'] })).toBe(true);
  });

  it('has no postflop categories before the flop', () => {
    expect(matchesFilter(hand, [], { made: ['two-pair'] })).toBe(false);
    expect(matchesFilter(hand, [], { draws: ['gutshot'] })).toBe(false);
  });

  it('matches the matrix selection and minimum weight', () => {
    const matrix = { ...EMPTY_SELECTION, cell: 'AA' };
    expect(matchesFilter(hand, [], { matrix })).toBe(true);
    expect(matchesFilter(hand, [], { matrix: { ...matrix, cell: 'KK' } })).toBe(false);
    expect(matchesFilter(hand, [], { minWeight: 0.5 }, 0.4)).toBe(false);
    expect(matchesFilter(hand, [], { minWeight: 0.5 })).toBe(true);
  });
});

describe('computeFeatures', () => {
  it('ranks premium preflop hands above junk', () => {
    const strength = (cards: string) => computeFeatures(parseHand(cards), []).strength;
    expect(strength('AsAhKsKh')).toBeGreaterThan(strength('JhTc9h8c'));
    expect(strength('JhTc9h8c')).toBeGreaterThan(strength('9c6d3s2h'));
    expect(strength('AsAhKsKh')).toBeGreaterThan(strength('AsAhKdKc'));
    expect(strength('2s2h2d2c')).toBeGreaterThanOrEqual(0);
    expect(strength('AsAhAdAc')).toBeLessThan(strength('AsAhKsKh'));
    expect(computeFeatures(hand, [])).toMatchObject({
      preflopTags: ['AAxx', 'rainbow'],
      postflop: null,
    });
  });

  it('builds postflop strength from the made hand, draws and nuts', () => {
    const base = computeFeatures(hand, flop);
    expect(base.postflop?.made).toBe('two-pair');
    categories.postflop.mockReturnValue({ made: 'two-pair', isNuts: false, draws: [] });
    expect(computeFeatures(hand, flop).strength).toBeLessThan(base.strength);
    categories.postflop.mockReturnValue({ made: 'two-pair', isNuts: true, draws: [] });
    expect(computeFeatures(hand, flop).strength).toBeGreaterThanOrEqual(0.97);
    categories.postflop.mockReturnValue({
      made: 'straight-flush',
      isNuts: false,
      draws: ['wrap', 'nut-flush-draw'],
    });
    expect(computeFeatures(hand, flop).strength).toBeLessThanOrEqual(1);
  });

  it('reuses preflop tags the caller already has', () => {
    categories.preflop.mockClear();
    expect(computeFeatures(hand, flop, ['pair']).preflopTags).toEqual(['pair']);
    expect(categories.preflop).not.toHaveBeenCalled();
  });
});
