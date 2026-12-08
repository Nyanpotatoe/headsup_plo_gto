/* The category breakdown: preflop by `PreflopTag`, postflop by made hand and by draw. */
import { categorizePostflop, categorizePreflop } from '@/core';
import type { Board, DrawTag, Hand, MadeHandClass, PreflopTag } from '@/core';
import { eachInSlices } from '@/solutions';
import type { GroupStat, HandStrategy } from '@/solutions';
import type { HandGroup, HandTableData } from './handGroups';
import { DRAW_LABELS, MADE_LABELS, PREFLOP_LABELS } from './labels';
import type { CategoryFilters } from './useStudyStore';

export interface CategorySection {
  field: keyof CategoryFilters;
  title: string;
  /** Every category in display order, empty ones included. */
  rows: readonly (GroupStat & { label: string })[];
}

export interface Breakdown {
  totalCombos: number;
  sections: readonly CategorySection[];
}

interface Traits {
  preflopTags: readonly PreflopTag[];
  made: readonly MadeHandClass[];
  draws: readonly DrawTag[];
}

function traitsOf(hand: Hand, board: Board): Traits {
  if (board.length < 3) return { preflopTags: categorizePreflop(hand), made: [], draws: [] };
  const { made, draws } = categorizePostflop(hand, board);
  return { preflopTags: [], made: [made], draws };
}

/* Traits depend only on the board and the suit-equivalent key, and are costly postflop. */
const CACHED_BOARDS = 3;
const traitCache = new Map<string, Map<string, Traits>>();

function traitsForBoard(board: Board): Map<string, Traits> {
  const key = board.join('');
  const cached = traitCache.get(key) ?? new Map<string, Traits>();
  traitCache.delete(key);
  traitCache.set(key, cached);
  for (const oldest of traitCache.keys()) {
    if (traitCache.size <= CACHED_BOARDS) break;
    traitCache.delete(oldest);
  }
  return cached;
}

interface Totals {
  combos: number;
  freqs: number[];
  ev: number;
}

/** What gets counted: a preflop group, or one combo from the flop on. */
interface Counted {
  weight: number;
  freqs: readonly number[];
  evs: readonly number[];
}

function tally<K extends string>(labels: Readonly<Record<K, string>>, actionCount: number) {
  const totals = new Map<string, Totals>(
    Object.keys(labels).map((key) => [
      key,
      { combos: 0, freqs: new Array<number>(actionCount).fill(0), ev: 0 },
    ]),
  );
  return {
    add(key: K, item: Counted): void {
      const t = totals.get(key);
      if (!t) return;
      t.combos += item.weight;
      for (let a = 0; a < actionCount; a++) {
        const share = item.weight * (item.freqs[a] ?? 0);
        t.freqs[a] = (t.freqs[a] as number) + share;
        t.ev += share * (item.evs[a] ?? 0);
      }
    },
    rows(): CategorySection['rows'] {
      return [...totals].map(([key, t]) => {
        const mean = (x: number) => (t.combos > 0 ? x / t.combos : 0);
        const label = labels[key as K];
        return { key, label, combos: t.combos, freqs: t.freqs.map(mean), ev: mean(t.ev) };
      });
    },
  };
}

export async function computeBreakdown(
  data: HandTableData,
  isLive: () => boolean = () => true,
): Promise<Breakdown> {
  const { board, actions } = data.strategy.node;
  const cache = traitsForBoard(board);
  const preflopTags = tally(PREFLOP_LABELS, actions.length);
  const made = tally(MADE_LABELS, actions.length);
  const draws = tally(DRAW_LABELS, actions.length);
  // Preflop a table group is one key. Postflop groups can mix categories (backdoor draws), so the
  // exact combos are counted instead.
  const preflop = board.length < 3;
  const count = preflop ? data.groups.length : data.strategy.hands.length;
  await eachInSlices(count, (i) => {
    if ((i & 255) === 0 && !isLive()) throw new Error('breakdown abandoned');
    const group = preflop ? (data.groups[i] as HandGroup) : null;
    const combo = (group ? group.hands[0] : data.strategy.hands[i]) as HandStrategy;
    const item: Counted = group ?? combo;
    let traits = cache.get(combo.key);
    if (!traits) {
      traits = traitsOf(combo.hand, board);
      cache.set(combo.key, traits);
    }
    for (const tag of traits.preflopTags) preflopTags.add(tag, item);
    for (const cls of traits.made) made.add(cls, item);
    for (const draw of traits.draws) draws.add(draw, item);
  });
  const sections: CategorySection[] =
    board.length < 3
      ? [{ field: 'preflopTags', title: 'Hand type', rows: preflopTags.rows() }]
      : [
          { field: 'made', title: 'Made hand', rows: made.rows() },
          // No draws are left once the river is out.
          ...(board.length < 5
            ? [{ field: 'draws' as const, title: 'Draws', rows: draws.rows() }]
            : []),
        ];
  return { totalCombos: data.summary.totalCombos, sections };
}
