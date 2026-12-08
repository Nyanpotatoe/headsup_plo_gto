import { describe, expect, it } from 'vitest';
import { parseCards, parseHand } from '@/core';
import type { Board } from '@/core';
import { createFixtureProvider } from '@/solutions';
import type { HandStrategy, NodeStrategy } from '@/solutions';
import { computeBreakdown } from './categories';
import { groupHands } from './handGroups';
import { createLooseKey, liveSuits } from './looseKey';

const board = (cards: string) => parseCards(cards) as unknown as Board;
const same = (on: string, a: string, b: string) => {
  const key = createLooseKey(board(on));
  return key(parseHand(a)) === key(parseHand(b));
};

describe('liveSuits', () => {
  it('needs two board cards with a card to come, or three on the river', () => {
    // Suits in c, d, h, s order.
    expect(liveSuits(board('Ks7s2d'))).toEqual([false, false, false, true]);
    expect(liveSuits(board('Ks7s2d2h3c'))).toEqual([false, false, false, false]);
    expect(liveSuits(board('Ks7s2s3h3d'))).toEqual([false, false, false, true]);
  });
});

describe('createLooseKey', () => {
  it('merges suits that cannot make a flush or flush draw', () => {
    expect(same('Ks7s2d', 'AhKh9c8c', 'AcKd9h8d')).toBe(true);
    // A lone card of the board's suit cannot flush either.
    expect(same('Ks7s2d', 'As9h8c6d', 'Ac9h8c6d')).toBe(true);
  });

  it('keeps a two-card flush or flush draw apart, and by which cards hold it', () => {
    expect(same('Ks7s2d', 'AsQs9c8h', 'AhQh9c8h')).toBe(false);
    expect(same('Ks7s2d', 'AsQs9c8h', 'AsQh9s8h')).toBe(false);
    expect(same('Ks7s2d', 'AsQs9c8h', 'AsQs9d8c')).toBe(true);
  });

  it('never merges different ranks', () => {
    expect(same('Ks7s2d', 'AhQh9c8c', 'AhQh9c7c')).toBe(false);
  });

  it('tells the two flush draws of a two-tone turn apart', () => {
    expect(same('As7sKh2h', 'QsJs9c8d', 'QhJh9c8d')).toBe(false);
    // On the river only the suit with three cards is left.
    expect(same('As7sKh2h3s', 'QhJh9c8d', 'QcJc9h8d')).toBe(true);
  });

  it('merges everything but ranks on a rainbow river', () => {
    expect(same('Ks7h2d9c3s', 'AsQsJh8h', 'AdQcJc8d')).toBe(true);
  });
});

describe('loose groups', () => {
  const hand = (cards: string, key: string, weight: number, freqs: number[], evs: number[]) =>
    ({ hand: parseHand(cards), key, weight, freqs, evs }) satisfies HandStrategy;

  async function flop(): Promise<NodeStrategy> {
    const node = await createFixtureProvider().getNode('fixture', ['r100']);
    return {
      node: { ...node, board: board('Ks7d2c') },
      hands: [
        // The first has a backdoor flush draw in diamonds, the second none.
        hand('AdQd9s8h', 'a', 3, [1, 0], [0, -1]),
        hand('AsQh9d8c', 'b', 1, [0, 1], [0, 3]),
      ],
      summary: { freqs: [0.75, 0.25], totalCombos: 4, ev: 0 },
    };
  }

  it('averages weight, frequencies and EVs by weight, keeping the exact combos', async () => {
    const { groups } = await groupHands(await flop());
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ weight: 4, freqs: [0.75, 0.25], evs: [0, 0], bestEv: 0 });
    expect(groups[0]?.hands.map((h) => h.evs[1])).toEqual([-1, 3]);
  });

  it('counts categories combo by combo, as merged combos can differ in backdoor draws', async () => {
    const { sections } = await computeBreakdown(await groupHands(await flop()));
    const draws = sections.find((s) => s.field === 'draws');
    expect(draws?.rows.find((r) => r.key === 'backdoor-flush-draw')).toMatchObject({
      combos: 3,
      freqs: [1, 0],
    });
  });
});
