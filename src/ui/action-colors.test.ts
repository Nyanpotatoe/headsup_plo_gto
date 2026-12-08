import { describe, expect, it } from 'vitest';
import type { Action, ActionKind } from '@/solutions';
import { actionColor, actionSegments } from './action-colors';

const action = (id: string, kind: ActionKind, amount = 0): Action => ({
  id,
  kind,
  amount,
  label: id,
});

const fold = action('f', 'fold');
const check = action('x', 'check');
const call = action('c', 'call', 2);
const b33 = action('b33', 'bet', 3);
const b66 = action('b66', 'bet', 6);
const b100 = action('b100', 'bet', 9);
const allin = action('allin', 'allin', 97);

describe('actionColor', () => {
  const node = [fold, call, b33, b66, b100, allin];

  it('colors fold and passive actions', () => {
    expect(actionColor(fold, node)).toBe('var(--color-action-fold)');
    expect(actionColor(call, node)).toBe('var(--color-action-passive)');
    expect(actionColor(check, [check, b33])).toBe('var(--color-action-passive)');
  });

  it('ranks bets by size', () => {
    expect([b33, b66, b100].map((a) => actionColor(a, node))).toEqual([
      'var(--color-action-agg-1)',
      'var(--color-action-agg-2)',
      'var(--color-action-agg-3)',
    ]);
  });

  it('ranks by amount, not by position in the list', () => {
    const shuffled = [b100, allin, b33, fold, b66];
    expect(actionColor(b33, shuffled)).toBe('var(--color-action-agg-1)');
    expect(actionColor(b100, shuffled)).toBe('var(--color-action-agg-3)');
  });

  it('ranks within the node only', () => {
    expect(actionColor(b100, [check, b100])).toBe('var(--color-action-agg-1)');
  });

  it('treats raises like bets', () => {
    const small = action('r50', 'raise', 5);
    const big = action('r100', 'raise', 10);
    expect(actionColor(big, [fold, small, big])).toBe('var(--color-action-agg-2)');
  });

  it('clamps beyond the fourth size', () => {
    const sizes = [1, 2, 3, 4, 5, 6].map((n) => action(`b${n}`, 'bet', n));
    expect(sizes.map((a) => actionColor(a, sizes)).slice(3)).toEqual(
      Array(3).fill('var(--color-action-agg-4)'),
    );
  });

  it('always uses the all-in color for all-in, which never takes a size rank', () => {
    expect(actionColor(allin, node)).toBe('var(--color-action-allin)');
    const shove = action('allin', 'allin', 1);
    expect(actionColor(b33, [shove, b33])).toBe('var(--color-action-agg-1)');
  });
});

describe('actionSegments', () => {
  it('aligns frequencies, colors and labels with the actions', () => {
    expect(actionSegments([fold, b33], [0.25, 0.75])).toEqual([
      { value: 0.25, color: 'var(--color-action-fold)', label: 'f' },
      { value: 0.75, color: 'var(--color-action-agg-1)', label: 'b33' },
    ]);
  });

  it('fills missing frequencies with zero', () => {
    expect(actionSegments([fold, call], []).map((s) => s.value)).toEqual([0, 0]);
  });
});
