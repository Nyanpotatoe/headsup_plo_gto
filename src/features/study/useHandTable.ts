import { useNodeStrategy } from '@/solutions';
import type { ActionPath, HandFilterSpec, NodeStrategy } from '@/solutions';
import { groupHands } from './handGroups';
import type { HandTableData } from './handGroups';
import { useSliced } from './useSliced';

const cache = new WeakMap<NodeStrategy, HandTableData>();

export interface HandTableState {
  data: HandTableData | undefined;
  loading: boolean;
  error: Error | null;
}

/** The node's filtered strategy, grouped into table rows. */
export function useHandTable(
  spotId: string,
  path: ActionPath,
  spec: HandFilterSpec | undefined,
): HandTableState {
  const strategy = useNodeStrategy(spotId, path, spec);
  const grouped = useSliced(strategy.data, groupHands, cache);
  return {
    data: grouped.result,
    loading: strategy.loading || grouped.busy,
    error: strategy.error,
  };
}
