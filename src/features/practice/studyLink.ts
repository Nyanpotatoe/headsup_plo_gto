import type { Hand } from '@/core';
import type { NodeState } from '@/solutions';

/**
 * The Study URL of a decision: its spot and path, with the hand preselected. Features don't import
 * each other, so the query format is the contract (read by Study's `parseStudyQuery`).
 */
export function studyLink({ spotId, path }: NodeState, hand: Hand): string {
  const query = [`spot=${encodeURIComponent(spotId)}`];
  if (path.length > 0) query.push(`path=${path.join('.')}`);
  query.push(`hand=${hand.join('')}`);
  return `/study?${query.join('&')}`;
}
