/*
 * The hand table's rows, expandable to exact combos. Preflop there is one per suit-equivalent group
 * (`HandStrategy.key`); from the flop on, groups also merge suits that cannot flush (`looseKey`).
 */
import { formatCards } from '@/core';
import { eachInSlices } from '@/solutions';
import type { HandStrategy, NodeStrategy, StrategySummary } from '@/solutions';
import { createLooseKey } from './looseKey';

export interface HandGroup {
  id: string;
  /** The group's combos that passed the filter, in range order. Never empty. */
  hands: HandStrategy[];
  /** Summed reach weight. */
  weight: number;
  /** Weight-averaged over the combos, as are `evs`: merged combos may play differently. */
  freqs: readonly number[];
  evs: readonly number[];
  /** The highest of `evs`. */
  bestEv: number;
}

export interface ComboRow {
  id: string;
  parent: HandGroup;
  combo: HandStrategy;
}

export type TableRow = HandGroup | ComboRow;

export const isCombo = (row: TableRow): row is ComboRow => 'combo' in row;

export const comboId = (hand: HandStrategy): string => `${hand.key}:${formatCards(hand.hand)}`;

export interface HandTableData {
  strategy: NodeStrategy;
  groups: readonly HandGroup[];
  /** Over the (filtered) hands of `strategy`; `strategy.summary` covers the full range. */
  summary: StrategySummary;
}

export const maxOf = (values: readonly number[]): number =>
  values.length > 0 ? Math.max(...values) : 0;

/** Running weighted sums of one group; `uniform` while every combo so far plays like the first. */
interface Sums {
  group: HandGroup;
  first: HandStrategy;
  uniform: boolean;
  freqs: number[];
  evs: number[];
}

const samePlay = (a: HandStrategy, b: HandStrategy): boolean =>
  a.key === b.key ||
  (a.freqs.every((f, i) => f === b.freqs[i]) && a.evs.every((ev, i) => ev === b.evs[i]));

function addTo(sums: Sums, hand: HandStrategy): void {
  if (sums.uniform) {
    if (samePlay(sums.first, hand)) return;
    // The first combo that differs: seed the sums with everything before it.
    sums.uniform = false;
    sums.freqs = sums.first.freqs.map((f) => f * sums.group.weight);
    sums.evs = sums.first.evs.map((ev) => ev * sums.group.weight);
  }
  for (let a = 0; a < sums.freqs.length; a++) {
    sums.freqs[a] = (sums.freqs[a] as number) + hand.weight * (hand.freqs[a] ?? 0);
    sums.evs[a] = (sums.evs[a] as number) + hand.weight * (hand.evs[a] ?? 0);
  }
}

/** Replaces the first combo's numbers with the averages where the group turned out to be mixed. */
function settle({ group, uniform, freqs, evs }: Sums): void {
  if (uniform || group.weight <= 0) return;
  group.freqs = freqs.map((f) => f / group.weight);
  group.evs = evs.map((ev) => ev / group.weight);
  group.bestEv = maxOf(group.evs);
}

/** Sliced, because a preflop range is 270k combos. Rejects if `isLive` turns false. */
export async function groupHands(
  strategy: NodeStrategy,
  isLive: () => boolean = () => true,
): Promise<HandTableData> {
  const { board, actions } = strategy.node;
  const looseKey = board.length >= 3 ? createLooseKey(board) : null;
  const byKey = new Map<string | number, Sums>();
  const all: Sums[] = [];
  const n = actions.length;
  const freqs = new Array<number>(n).fill(0);
  let totalCombos = 0;
  let ev = 0;
  await eachInSlices(strategy.hands.length, (i) => {
    if ((i & 1023) === 0 && !isLive()) throw new Error('grouping abandoned');
    const hand = strategy.hands[i] as HandStrategy;
    const key = looseKey ? looseKey(hand.hand) : hand.key;
    let sums = byKey.get(key);
    if (!sums) {
      const group: HandGroup = {
        id: looseKey ? `~${key}` : hand.key,
        hands: [],
        weight: 0,
        freqs: hand.freqs,
        evs: hand.evs,
        bestEv: maxOf(hand.evs),
      };
      sums = { group, first: hand, uniform: true, freqs: [], evs: [] };
      byKey.set(key, sums);
      all.push(sums);
    } else addTo(sums, hand);
    sums.group.hands.push(hand);
    sums.group.weight += hand.weight;
    totalCombos += hand.weight;
    for (let a = 0; a < n; a++) {
      const share = hand.weight * (hand.freqs[a] ?? 0);
      freqs[a] = (freqs[a] as number) + share;
      ev += share * (hand.evs[a] ?? 0);
    }
  });
  await eachInSlices(all.length, (i) => settle(all[i] as Sums));
  const groups = all.map((sums) => sums.group);
  const mean = (x: number) => (totalCombos > 0 ? x / totalCombos : 0);
  return { strategy, groups, summary: { freqs: freqs.map(mean), totalCombos, ev: mean(ev) } };
}

/** Group rows with the exact combos of expanded groups spliced in. */
export function tableRows(
  groups: readonly HandGroup[],
  expanded: ReadonlySet<string>,
): readonly TableRow[] {
  if (expanded.size === 0) return groups;
  const rows: TableRow[] = [];
  for (const group of groups) {
    rows.push(group);
    if (group.hands.length < 2 || !expanded.has(group.id)) continue;
    for (const combo of group.hands) rows.push({ id: comboId(combo), parent: group, combo });
  }
  return rows;
}

/** The cursor row if it is still listed, else the first row holding the selected cards; or -1. */
export function selectedIndex(
  rows: readonly TableRow[],
  selected: { hand: readonly string[]; rowId: string } | null,
): number {
  if (!selected) return -1;
  const exact = rows.findIndex((row) => row.id === selected.rowId);
  if (exact >= 0) return exact;
  // Compared card by card: joining 270k hands into strings would cost a frame.
  const holds = ({ hand }: HandStrategy) => hand.every((card, i) => card === selected.hand[i]);
  return rows.findIndex((row) => (isCombo(row) ? holds(row.combo) : row.hands.some(holds)));
}
