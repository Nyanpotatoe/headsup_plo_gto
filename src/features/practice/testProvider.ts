/* Test support: the real bet tree with a tiny range and a flat strategy, so any line is playable. */
import { parseHand } from '@/core';
import { SPOTS, createFixtureProvider, nodeAt } from '@/solutions';
import type { NodeState, SolutionProvider } from '@/solutions';
import { assert } from '@/lib';

const HANDS = [
  'AsAhKsKh',
  'AdAcQdJc',
  'KdKcTs9s',
  'QsQhJhTh',
  '9d8d7c6c',
  '5s4s3h2h',
  'Th8c6s4d',
  '7h7d2c2d',
].map(parseHand);

export interface TreeProviderOptions {
  /** Defaults to every action equally often. */
  freqs?: (node: NodeState) => readonly number[];
}

const uniform = (node: NodeState) => node.actions.map(() => 1 / node.actions.length);

export function createTreeProvider({
  freqs = uniform,
}: TreeProviderOptions = {}): SolutionProvider {
  const spot = SPOTS[0];
  assert(spot, 'no spot');
  return {
    ...createFixtureProvider(),
    id: 'tree',
    listSpots: async () => [spot],
    getNode: async (_id, path) => nodeAt(spot, path),
    getRange: async () => HANDS.map((hand) => ({ hand, weight: 1 })),
    async getHandStrategy(_id, path, hand) {
      const node = nodeAt(spot, path);
      if (!node.toAct || hand.some((card) => node.board.includes(card))) return null;
      return {
        key: hand.join(''),
        hand,
        weight: 1,
        freqs: freqs(node),
        evs: node.actions.map((_, i) => i * 0.1),
      };
    },
  };
}
