import { useEffect } from 'react';
import { useHandStrategy } from '@/solutions';
import type { NodeState } from '@/solutions';
import { useStudyStore } from './useStudyStore';

/**
 * The selected hand's strategy at this node. The selection survives walking the tree and is dropped
 * only once the new node says the hand is no longer in range.
 */
export function useSelectedHand(node: NodeState) {
  const hand = useStudyStore((s) => s.selected?.hand ?? null);
  const linked = useStudyStore((s) => s.selected?.linkedPath === node.path.join('.'));
  const select = useStudyStore((s) => s.select);
  const { data, loading, error } = useHandStrategy(node.spotId, node.path, hand);

  const kept = data != null && (data.weight > 0 || linked);
  const gone = hand !== null && !loading && !error && !kept;
  useEffect(() => {
    if (gone) select(null);
  }, [gone, select]);

  return { hand, strategy: data, loading };
}
