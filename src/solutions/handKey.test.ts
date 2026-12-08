// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { canonicalHand, formatCards, parseCards, preflopClasses } from '@/core';
import { comboOfHand, handOfCombo } from './combos';
import { buildClassMap } from './isomorphism';

vi.setConfig({ testTimeout: 60_000 });

/*
 * `HandStrategy.key` is spelled from a class representative instead of calling `canonicalHand`,
 * which would add over half a second to a flop node. These pin down how the two relate.
 */
describe('class keys against core canonicalHand', () => {
  it('are canonicalHand itself before the flop', () => {
    const { classOf, reps } = buildClassMap([]);
    const different = preflopClasses().filter(({ key, representative }) => {
      const rep = reps[classOf[comboOfHand(representative)] as number] as number;
      return formatCards(handOfCombo(rep)) !== key;
    });
    expect(reps).toHaveLength(preflopClasses().length);
    expect(different).toEqual([]);
  });

  it.each(['Ks7d2c', 'Ks7s2c', 'Ks7s2s', 'KsKd7c', 'Ks7s2s3h', 'Kh7s2cKd9d'])(
    'group hands exactly as canonicalHand does on %s',
    (cards) => {
      const board = parseCards(cards);
      const { classOf, reps } = buildClassMap(board);
      const keys = new Map<number, string>();
      let split = 0;
      for (let id = 0; id < classOf.length; id += 41) {
        const cls = classOf[id] as number;
        if (cls < 0) continue;
        let key = keys.get(cls);
        if (!key) {
          key = canonicalHand(handOfCombo(reps[cls] as number), board);
          keys.set(cls, key);
        }
        if (canonicalHand(handOfCombo(id), board) !== key) split++;
      }
      expect(split).toBe(0);
      // And no two classes share a key.
      expect(new Set(keys.values()).size).toBe(keys.size);
    },
  );
});
