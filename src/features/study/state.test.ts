import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_SELECTION } from '@/core';
import type { MatrixSelection } from '@/core';
import { buildFilterSpec } from './filterSpec';
import { loadRecentBoards, rememberBoard, usableBoards } from './recentBoards';
import { parseSearch } from './search';
import { escapeSelection, withCell } from './selection';
import { formatStudyQuery, parseStudyQuery } from './urlState';
import { NO_CATEGORIES, useStudyStore } from './useStudyStore';

const FULL: MatrixSelection = {
  cell: 'AKs',
  low: 'QJ',
  suits: ['s', 'h', null, null],
  pattern: 'double-suited',
  merged: true,
};

describe('URL state', () => {
  it('round-trips the path with board steps and the whole selection', () => {
    const query = { spotId: 'hu-100', path: ['c', 'x', 'board:Ks7d2c', 'x'], selection: FULL };
    const text = formatStudyQuery(query);
    expect(text).toBe(
      'spot=hu-100&path=c.x.board:Ks7d2c.x&cell=AKs&low=QJ&suits=s,h,,&pattern=double-suited&merged=1',
    );
    expect(parseStudyQuery(`?${text}`)).toEqual(query);
  });

  it('leaves out everything that is unset', () => {
    const empty = { spotId: null, path: [], selection: EMPTY_SELECTION };
    expect(formatStudyQuery(empty)).toBe('');
    expect(parseStudyQuery('').selection).toMatchObject({
      cell: null,
      pattern: null,
      merged: false,
    });
  });

  it('ignores unknown values', () => {
    const { selection } = parseStudyQuery('?cell=ZZ&low=QJ&suits=q,h&pattern=suited&merged=yes');
    expect(selection).toEqual({
      cell: null,
      low: null,
      suits: [null, null, null, null],
      pattern: null,
      merged: false,
    });
    expect(parseStudyQuery('?cell=QJs&low=AK&suits=x,h,,').selection).toMatchObject({
      low: null,
      suits: [null, 'h', null, null],
    });
  });
});

describe('selection transitions', () => {
  it('resets the narrower levels when the cell changes', () => {
    expect(withCell(FULL, 'QJo')).toEqual({
      cell: 'QJo',
      low: null,
      suits: [null, null, null, null],
      pattern: 'double-suited',
      merged: true,
    });
  });

  it('clears the innermost level first and keeps merge', () => {
    const steps: MatrixSelection[] = [];
    for (let s: MatrixSelection | null = FULL; s; s = escapeSelection(s)) steps.push(s);
    expect(steps.map((s) => [s.suits[0], s.pattern, s.low, s.cell])).toEqual([
      ['s', 'double-suited', 'QJ', 'AKs'],
      [null, 'double-suited', 'QJ', 'AKs'],
      [null, null, 'QJ', 'AKs'],
      [null, null, null, 'AKs'],
      [null, null, null, null],
    ]);
    expect(steps.at(-1)?.merged).toBe(true);
  });
});

describe('search parsing', () => {
  it.each([
    ['', {}],
    ['AK', { containsRanks: 'AK' }],
    ['aa k', { containsRanks: 'AAK' }],
    ['AsKs', { containsCards: ['As', 'Ks'] }],
    ['asKS', { containsCards: ['As', 'Ks'] }],
    ['AsK', { containsRanks: 'AK', containsCards: ['As'] }],
    ['T9', { containsRanks: 'T9' }],
  ])('reads "%s"', (text, spec) => {
    expect(parseSearch(text)).toEqual({ valid: true, spec });
  });

  it.each(['x', 's', 'AsAs', 'AKQJT', '10', 'A?'])('rejects "%s"', (text) => {
    expect(parseSearch(text)).toEqual({ valid: false, spec: {} });
  });
});

describe('filter spec', () => {
  const categories = { preflopTags: ['rainbow'], made: ['set'], draws: [] } as const;

  it('is undefined when nothing filters, merge included', () => {
    const selection = { ...EMPTY_SELECTION, merged: true };
    expect(
      buildFilterSpec({ selection, search: 'zz', categories: NO_CATEGORIES, street: 'preflop' }),
    ).toBeUndefined();
  });

  it('applies only the categories of the street', () => {
    const base = { selection: EMPTY_SELECTION, search: 'A', categories };
    expect(buildFilterSpec({ ...base, street: 'preflop' })).toEqual({
      containsRanks: 'A',
      preflopTags: ['rainbow'],
    });
    expect(buildFilterSpec({ ...base, street: 'flop' })).toEqual({
      containsRanks: 'A',
      made: ['set'],
    });
  });

  it('carries the matrix selection with pattern and merge', () => {
    const spec = buildFilterSpec({ selection: FULL, search: '', street: 'flop' });
    expect(spec).toEqual({ matrix: FULL });
  });
});

describe('store', () => {
  const initial = useStudyStore.getState();
  beforeEach(() => useStudyStore.setState(initial, true));
  const state = () => useStudyStore.getState();

  it('toggles category filters and clears them with the search', () => {
    state().toggleCategory('made', 'set');
    state().toggleCategory('made', 'flush');
    state().toggleCategory('made', 'set');
    state().setSearch('AK');
    expect(state().categories.made).toEqual(['flush']);
    state().clearFilters();
    expect(state()).toMatchObject({ search: '', categories: NO_CATEGORIES });
  });

  it('cycles a sort column through descending, ascending and off', () => {
    const seen = [1, 2, 3].map(() => {
      state().cycleSort('ev');
      return state().sort?.ascending ?? null;
    });
    expect(seen).toEqual([false, true, null]);
    state().cycleSort('ev');
    state().cycleSort('weight');
    expect(state().sort).toEqual({ key: 'weight', ascending: false });
  });

  it('opens and closes groups', () => {
    state().setExpanded('a', true);
    expect(state().expanded.has('a')).toBe(true);
    state().setExpanded('a', false);
    expect(state().expanded.size).toBe(0);
  });
});

describe('recent boards', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the last five distinct boards, newest first', () => {
    for (const card of ['2c', '3c', '4c', '5c', '6c', '7c', '3c'] as const) rememberBoard([card]);
    expect(loadRecentBoards()).toEqual(['3c', '7c', '6c', '5c', '4c']);
  });

  it('offers only boards of the right size that avoid dead cards', () => {
    rememberBoard(['Ks', '7d', '2c']);
    rememberBoard(['Ah']);
    expect(usableBoards(3, [])).toEqual([['Ks', '7d', '2c']]);
    expect(usableBoards(1, ['Ah'])).toEqual([]);
  });

  it('survives broken storage', () => {
    localStorage.setItem('hupl:study:boards:v1', '{nope');
    expect(loadRecentBoards()).toEqual([]);
  });
});
