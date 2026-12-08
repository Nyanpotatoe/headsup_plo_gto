/*
 * UI state of the Study screen. Spot, path and matrix selection live in the URL, not here.
 *   view          matrix mode, and which columns the hand table shows
 *   panel         right-hand tab
 *   search        raw text of the hand search box
 *   categories    category filters toggled in the breakdown
 *   sort          hand table sort; null = the range's own order (highest hands first)
 *   selected      the hand shown in the detail panel, and the table row the cursor is on
 *   expanded      hand keys whose exact combos are listed
 *   proportional  matrix fill height follows combos
 */
import { create } from 'zustand';
import type { DrawTag, Hand, MadeHandClass, PreflopTag } from '@/core';
import type { MatrixMode } from '@/ui';

export interface CategoryFilters {
  preflopTags: readonly PreflopTag[];
  made: readonly MadeHandClass[];
  draws: readonly DrawTag[];
}

/** 'weight', 'ev', 'freq:<action index>' or 'actionEv:<action index>'. */
export type SortKey = 'weight' | 'ev' | `freq:${number}` | `actionEv:${number}`;
export interface Sort {
  key: SortKey;
  ascending: boolean;
}

export interface SelectedHand {
  hand: Hand;
  rowId: string;
  /** The path a link selected this hand at: it stays selected there even if it never gets there. */
  linkedPath?: string;
}

export type Panel = 'hands' | 'categories' | 'engine';

export const NO_CATEGORIES: CategoryFilters = { preflopTags: [], made: [], draws: [] };

export interface StudyState {
  view: MatrixMode;
  panel: Panel;
  search: string;
  categories: CategoryFilters;
  sort: Sort | null;
  selected: SelectedHand | null;
  expanded: ReadonlySet<string>;
  proportional: boolean;
  setView: (view: MatrixMode) => void;
  setPanel: (panel: Panel) => void;
  setSearch: (search: string) => void;
  toggleCategory: <F extends keyof CategoryFilters>(
    field: F,
    value: CategoryFilters[F][number],
  ) => void;
  clearFilters: () => void;
  /** Cycles a column: descending, ascending, unsorted. */
  cycleSort: (key: SortKey) => void;
  select: (selected: SelectedHand | null) => void;
  setExpanded: (key: string, expanded: boolean) => void;
  setProportional: (proportional: boolean) => void;
}

export const useStudyStore = create<StudyState>()((set) => ({
  view: 'strategy',
  panel: 'hands',
  search: '',
  categories: NO_CATEGORIES,
  sort: null,
  selected: null,
  expanded: new Set<string>(),
  proportional: false,
  setView: (view) => set({ view }),
  setPanel: (panel) => set({ panel }),
  setSearch: (search) => set({ search }),
  toggleCategory: (field, value) =>
    set(({ categories }) => {
      const held: readonly string[] = categories[field];
      const next = held.includes(value) ? held.filter((v) => v !== value) : [...held, value];
      return { categories: { ...categories, [field]: next } };
    }),
  clearFilters: () => set({ search: '', categories: NO_CATEGORIES }),
  cycleSort: (key) =>
    set(({ sort }) => {
      if (sort?.key !== key) return { sort: { key, ascending: false } };
      return { sort: sort.ascending ? null : { key, ascending: true } };
    }),
  select: (selected) => set({ selected }),
  setExpanded: (key, open) =>
    set((state) => {
      const expanded = new Set(state.expanded);
      if (open) expanded.add(key);
      else expanded.delete(key);
      return { expanded };
    }),
  setProportional: (proportional) => set({ proportional }),
}));
