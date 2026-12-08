import { useEffect } from 'react';
import type { Hand } from '@/core';
import type { ActionPath } from '@/solutions';
import { useStudyStore } from './useStudyStore';

/** Preselects the hand a URL names, clearing leftover filters that could hide its row. */
export function useLinkedHand(hand: Hand | undefined, path: ActionPath): void {
  const cards = hand?.join('');
  const at = path.join('.');
  useEffect(() => {
    if (!cards) return;
    const { select, setPanel, clearFilters } = useStudyStore.getState();
    clearFilters();
    setPanel('hands');
    const linked = cards.match(/../g) as unknown as Hand;
    select({ hand: linked, rowId: '', linkedPath: at });
  }, [cards, at]);
}
