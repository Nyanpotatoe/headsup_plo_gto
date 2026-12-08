import type { MatrixSelection, Street } from '@/core';
import type { HandFilterSpec } from '@/solutions';
import { parseSearch } from './search';
import { isNarrowed } from './selection';
import type { CategoryFilters } from './useStudyStore';

export interface FilterInputs {
  selection: MatrixSelection;
  search: string;
  /** Omit to filter by matrix and search only. */
  categories?: CategoryFilters;
  street: Street;
}

/** Only the category fields the street's breakdown offers; the rest stay dormant in the store. */
export function activeCategories(categories: CategoryFilters, street: Street): CategoryFilters {
  return street === 'preflop'
    ? { preflopTags: categories.preflopTags, made: [], draws: [] }
    : { preflopTags: [], made: categories.made, draws: categories.draws };
}

/** undefined when nothing filters, so the provider can answer with its cached full range. */
export function buildFilterSpec(inputs: FilterInputs): HandFilterSpec | undefined {
  const { selection, search, categories, street } = inputs;
  const active = categories && activeCategories(categories, street);
  const spec: HandFilterSpec = {
    ...(isNarrowed(selection) && { matrix: selection }),
    ...parseSearch(search).spec,
    ...(active && active.preflopTags.length > 0 && { preflopTags: active.preflopTags }),
    ...(active && active.made.length > 0 && { made: active.made }),
    ...(active && active.draws.length > 0 && { draws: active.draws }),
  };
  return Object.keys(spec).length > 0 ? spec : undefined;
}
