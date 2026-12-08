import { describe, expect, it } from 'vitest';
import { parseHand } from '@/core';
import { createFixtureProvider } from '@/solutions';
import type { HandStrategy, NodeStrategy } from '@/solutions';
import { computeBreakdown } from './categories';
import { comboId, groupHands, selectedIndex, tableRows } from './handGroups';
import type { HandGroup } from './handGroups';
import { sortGroups } from './sortGroups';

const hand = (cards: string, key: string, weight: number, freqs: number[], evs: number[]) =>
  ({ hand: parseHand(cards), key, weight, freqs, evs }) satisfies HandStrategy;

async function sample(): Promise<NodeStrategy> {
  const node = await createFixtureProvider().getNode('fixture', ['r100']);
  const hands = [
    hand('AsAhKsKh', 'aakk', 1, [0, 1], [0, 4]),
    hand('AdAcKdKc', 'aakk', 0.5, [0, 1], [0, 4]),
    hand('9c6d3s2h', 'junk', 0.5, [1, 0], [0, -1]),
  ];
  return { node, hands, summary: { freqs: [0.25, 0.75], totalCombos: 2, ev: 3 } };
}

describe('groupHands', () => {
  it('groups by key, summing weight, and summarizes the hands', async () => {
    const { groups, summary } = await groupHands(await sample());
    expect(groups.map((g) => [g.id, g.hands.length, g.weight, g.bestEv])).toEqual([
      ['aakk', 2, 1.5, 4],
      ['junk', 1, 0.5, 0],
    ]);
    expect(summary).toEqual({ freqs: [0.25, 0.75], totalCombos: 2, ev: 3 });
  });

  it('can be abandoned', async () => {
    await expect(groupHands(await sample(), () => false)).rejects.toThrow('abandoned');
  });
});

describe('table rows', () => {
  it('lists the combos of expanded groups with ids from key and cards', async () => {
    const { groups } = await groupHands(await sample());
    expect(tableRows(groups, new Set())).toBe(groups);
    const rows = tableRows(groups, new Set(['aakk', 'junk']));
    expect(rows.map((r) => r.id)).toEqual(['aakk', 'aakk:AsAhKsKh', 'aakk:AdAcKdKc', 'junk']);
    const second = groups[0]?.hands[1] as HandStrategy;
    expect(selectedIndex(rows, { hand: second.hand, rowId: comboId(second) })).toBe(2);
    // A stale row id (another board's keys) falls back to the cards.
    expect(selectedIndex(groups, { hand: second.hand, rowId: 'old' })).toBe(0);
    expect(selectedIndex(rows, null)).toBe(-1);
  });
});

describe('sortGroups', () => {
  const group = (id: string, weight: number, bestEv: number, freq: number): HandGroup => ({
    id,
    hands: [],
    weight,
    bestEv,
    freqs: [freq, 1 - freq],
    evs: [0, bestEv],
  });
  const groups = [group('a', 2, -1, 0.5), group('b', 3, 5, 0.1), group('c', 1, 0, 0.9)];
  const ids = (list: readonly HandGroup[]) => list.map((g) => g.id).join('');

  it('sorts by weight, EV, frequency and action EV in both directions', () => {
    expect(sortGroups(groups, null)).toBe(groups);
    expect(ids(sortGroups(groups, { key: 'weight', ascending: false }))).toBe('bac');
    expect(ids(sortGroups(groups, { key: 'ev', ascending: true }))).toBe('acb');
    expect(ids(sortGroups(groups, { key: 'freq:0', ascending: false }))).toBe('cab');
    expect(ids(sortGroups(groups, { key: 'actionEv:1', ascending: false }))).toBe('bca');
  });

  it('is stable and agrees with a comparator sort on many rows', () => {
    const many = Array.from({ length: 5000 }, (_, i) => group(String(i), (i * 7919) % 101, 0, 0));
    const expected = [...many].sort((a, b) => b.weight - a.weight);
    expect(ids(sortGroups(many, { key: 'weight', ascending: false }))).toBe(ids(expected));
    expect(ids(sortGroups(many, { key: 'ev', ascending: false }))).toBe(ids(many));
  });
});

describe('computeBreakdown', () => {
  it('weights preflop tags by reach', async () => {
    const data = await groupHands(await sample());
    const { sections, totalCombos } = await computeBreakdown(data);
    expect(totalCombos).toBe(2);
    expect(sections.map((s) => s.field)).toEqual(['preflopTags']);
    const rows = Object.fromEntries(sections[0]?.rows.map((r) => [r.key, r]) ?? []);
    expect(rows['double-suited']).toMatchObject({ combos: 1.5, freqs: [0, 1], ev: 4 });
    expect(rows.rainbow).toMatchObject({ combos: 0.5, freqs: [1, 0] });
    expect(rows.monotone?.combos).toBe(0);
  });

  it('splits a flop into made hands and draws', async () => {
    const base = await sample();
    const flop = { ...base, node: { ...base.node, board: ['Kd', '7d', '2c'] as const } };
    const hands = [hand('AsAhJd9d', 'x', 1, [0.5, 0.5], [0, 1])];
    const { sections } = await computeBreakdown(await groupHands({ ...flop, hands }));
    expect(sections.map((s) => s.field)).toEqual(['made', 'draws']);
    const held = sections.map((s) => s.rows.filter((r) => r.combos > 0).map((r) => r.key));
    expect(held[0]).toEqual(['overpair']);
    expect(held[1]).toContain('flush-draw');
  });
});
