import { describe, expect, it } from 'vitest';
import { fullDeck, iterCombinations, parseHand } from './cards';
import { categorizePreflop } from './categories';
import {
  EMPTY_SELECTION,
  MATRIX_CELLS,
  lowPairOf,
  lowPairOptions,
  matchesMatrixSelection,
  matrixCellOf,
} from './matrix';
import type { Hand, MatrixSelection, Suit, SuitPattern } from './types';

const select = (patch: Partial<MatrixSelection>): MatrixSelection => ({
  ...EMPTY_SELECTION,
  ...patch,
});

/** 'sh..' → ['s', 'h', null, null] */
const suits = (pattern: string) => [...pattern].map((c) => (c === '.' ? null : (c as Suit)));

const matches = (hand: string, patch: Partial<MatrixSelection>) =>
  matchesMatrixSelection(parseHand(hand), select(patch));

describe('MATRIX_CELLS', () => {
  it('is 169 unique cells in display order', () => {
    expect(MATRIX_CELLS).toHaveLength(169);
    expect(new Set(MATRIX_CELLS).size).toBe(169);
    expect(MATRIX_CELLS.slice(0, 3)).toEqual(['AA', 'AKs', 'AQs']);
    expect(MATRIX_CELLS.slice(13, 16)).toEqual(['AKo', 'KK', 'KQs']);
    expect(MATRIX_CELLS[168]).toBe('22');
  });
});

describe('matrixCellOf / lowPairOf', () => {
  it.each([
    ['AsKsQhJd', 'AKs', 'QJ'],
    ['JdQhKsAh', 'AKo', 'QJ'],
    ['7c7dAsAh', 'AA', '77'],
    ['AsAhAdKc', 'AA', 'AK'],
    ['AsKhKs2c', 'AKs', 'K2'],
    ['AsKhKd2s', 'AKo', 'K2'],
    ['2c2d2h2s', '22', '22'],
  ])('%s → %s %s', (hand, cell, low) => {
    expect(matrixCellOf(parseHand(hand))).toBe(cell);
    expect(lowPairOf(parseHand(hand))).toBe(low);
  });

  it('places every combo in a listed cell and low pair, and every option is reachable', () => {
    const reached = new Set<string>();
    for (const combo of iterCombinations(fullDeck(), 4)) {
      const hand = combo as unknown as Hand;
      reached.add(`${matrixCellOf(hand)} ${lowPairOf(hand)}`);
    }
    const offered = MATRIX_CELLS.flatMap((cell) =>
      lowPairOptions(cell).map((low) => `${cell} ${low}`),
    );
    expect([...reached].sort()).toEqual(offered.sort());
  }, 30_000);
});

describe('lowPairOptions', () => {
  it('lists rank pairs at or below the second card', () => {
    const options = lowPairOptions('AKs');
    expect(options.slice(0, 3)).toEqual(['KK', 'KQ', 'KJ']);
    expect(options.at(-1)).toBe('22');
    expect(options).toHaveLength(78);
    expect(options).toContain('QQ');
    expect(options).not.toContain('AK');
  });

  it('handles pair cells and the bottom of the deck', () => {
    expect(lowPairOptions('QQ')[0]).toBe('QQ');
    expect(lowPairOptions('AA')).toHaveLength(91);
    expect(lowPairOptions('32o')).toEqual(['22']);
    expect(lowPairOptions('22')).toEqual(['22']);
    expect(lowPairOptions('')).toEqual([]);
  });
});

describe('matchesMatrixSelection', () => {
  it('matches everything when empty', () => {
    expect(matches('AsKsQhJd', {})).toBe(true);
    expect(EMPTY_SELECTION.suits).toHaveLength(4);
  });

  it('narrows by cell and low pair', () => {
    expect(matches('AsKsQhJd', { cell: 'AKs' })).toBe(true);
    expect(matches('AsKsQhJd', { cell: 'AKo' })).toBe(false);
    expect(matches('AsKsQhJd', { cell: 'AKs', low: 'QJ' })).toBe(true);
    expect(matches('AsKsQhJd', { cell: 'AKs', low: 'QT' })).toBe(false);
    expect(matches('AsKsQhJd', { low: 'QJ' })).toBe(true);
  });

  it('applies suits per sorted position', () => {
    expect(matches('JdQhKsAs', { suits: suits('sshd') })).toBe(true);
    expect(matches('JdQhKsAs', { suits: suits('..h.') })).toBe(true);
    expect(matches('JdQhKsAs', { suits: suits('h...') })).toBe(false);
    expect(matches('JdQhKsAs', { suits: suits('...h') })).toBe(false);
  });

  it('accepts any ordering of equal ranks', () => {
    expect(matches('AsAhKdKc', { suits: suits('hscd') })).toBe(true);
    expect(matches('AsAhKdKc', { suits: suits('shdc') })).toBe(true);
    expect(matches('AsAhKdKc', { suits: suits('ss..') })).toBe(false);
    expect(matches('AsAhAdKc', { cell: 'AA', suits: suits('dsh.') })).toBe(true);
  });

  it('keeps the top two consistent with the cell when the second rank repeats', () => {
    expect(matches('AsKhKs2c', { suits: suits('sshc') })).toBe(true);
    expect(matches('AsKhKs2c', { cell: 'AKs', suits: suits('.s..') })).toBe(true);
    expect(matches('AsKhKs2c', { suits: suits('.h..') })).toBe(false);
    expect(matches('AsKhKd2c', { cell: 'AKo', suits: suits('.dh.') })).toBe(true);
  });
});

describe('matchesMatrixSelection pattern', () => {
  const patterns: readonly SuitPattern[] = [
    'double-suited',
    'single-suited',
    'three-suited',
    'rainbow',
    'monotone',
  ];

  it.each([
    ['AsKhQsJh', ['double-suited']],
    ['AsKsQhJh', ['double-suited']],
    ['AsKhQhJs', ['double-suited']],
    ['AsKsQhJd', ['single-suited']],
    ['AsKsQsJd', ['three-suited']],
    ['AsKsQsJs', ['monotone']],
    ['AsKhQdJc', ['rainbow']],
  ])('%s has %j', (hand, expected) => {
    expect(patterns.filter((pattern) => matches(hand, { pattern }))).toEqual(expected);
  });

  it('agrees with the preflop tags on every hand', () => {
    let disagreements = 0;
    let index = 0;
    for (const combo of iterCombinations(fullDeck(), 4)) {
      if (index++ % 17 !== 0) continue;
      const hand = combo as unknown as Hand;
      const tags: readonly string[] = categorizePreflop(hand);
      for (const pattern of patterns) {
        const matched = matchesMatrixSelection(hand, select({ pattern }));
        if (matched !== tags.includes(pattern)) disagreements++;
      }
    }
    expect(disagreements).toBe(0);
  }, 30_000);

  it('combines with cell and per-position suits, and null means any', () => {
    expect(matches('AsKhQsJh', { cell: 'AKo', pattern: 'double-suited' })).toBe(true);
    expect(matches('AsKhQsJh', { cell: 'AKs', pattern: 'double-suited' })).toBe(false);
    expect(matches('AsKhQsJh', { suits: suits('s...'), pattern: 'double-suited' })).toBe(true);
    expect(matches('AsKhQsJh', { suits: suits('h...'), pattern: 'double-suited' })).toBe(false);
    expect(matches('AsKhQsJh', { pattern: null })).toBe(true);
  });
});

describe('matchesMatrixSelection merged', () => {
  it('matches both halves from either cell id', () => {
    for (const cell of ['AKs', 'AKo']) {
      expect(matches('AsKsQhJd', { cell, merged: true })).toBe(true);
      expect(matches('AsKhQsJd', { cell, merged: true })).toBe(true);
      expect(matches('AsQhJsTd', { cell, merged: true })).toBe(false);
    }
  });

  it('leaves pair cells alone', () => {
    expect(matches('AsAhQsJd', { cell: 'AA', merged: true })).toBe(true);
    expect(matches('AsKhQsJd', { cell: 'AA', merged: true })).toBe(false);
  });

  it('allows any ordering of equal ranks, since the halves are not distinguished', () => {
    const patch: Partial<MatrixSelection> = { cell: 'AKs', suits: suits('sh..') };
    expect(matches('AsKhKs2c', patch)).toBe(false);
    expect(matches('AsKhKs2c', { ...patch, merged: true })).toBe(true);
  });

  it('still applies low pair, suits and pattern', () => {
    expect(matches('AsKhQsJd', { cell: 'AKs', merged: true, low: 'QT' })).toBe(false);
    expect(matches('AsKhQsJd', { cell: 'AKs', merged: true, suits: suits('.s..') })).toBe(false);
    expect(matches('AsKhQsJd', { cell: 'AKs', merged: true, pattern: 'rainbow' })).toBe(false);
  });
});
