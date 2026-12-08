// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fullDeck, parseCards, parseHand, sortByRankDesc } from '@/core';
import {
  COMBO_COUNT,
  cardOfCode,
  codeOfCard,
  comboCodes,
  comboOfCodes,
  comboOfHand,
  handOfCombo,
} from './combos';
import { boardKey, buildClassMap } from './isomorphism';

describe('combos', () => {
  it('maps all 52 cards to codes and back', () => {
    const codes = fullDeck().map(codeOfCard);
    expect(new Set(codes).size).toBe(52);
    expect(codes.map(cardOfCode)).toEqual(fullDeck());
  });

  it('numbers every combo once, with hands in sortByRankDesc order', () => {
    expect(comboCodes()).toHaveLength(COMBO_COUNT * 4);
    for (let id = 0; id < COMBO_COUNT; id += 997) {
      const hand = handOfCombo(id);
      expect(hand).toEqual(sortByRankDesc(hand));
      expect(comboOfHand(hand)).toBe(id);
    }
    expect(handOfCombo(COMBO_COUNT - 1)).toEqual(['As', 'Ah', 'Ad', 'Ac']);
  });

  it('ignores card order', () => {
    const [a, b, c, d] = parseCards('2c As 7d Kh').map(codeOfCard) as [
      number,
      number,
      number,
      number,
    ];
    const id = comboOfHand(parseHand('AsKh7d2c'));
    expect(comboOfCodes(a, b, c, d)).toBe(id);
    expect(comboOfCodes(d, c, b, a)).toBe(id);
    expect(comboOfCodes(b, d, a, c)).toBe(id);
  });

  it('rejects duplicate cards', () => {
    expect(() => comboOfHand(['As', 'As', 'Kd', '2c'])).toThrow('invalid hand');
  });
});

describe('suit isomorphism', () => {
  const classOf = (map: ReturnType<typeof buildClassMap>, hand: string) =>
    map.classOf[comboOfHand(parseHand(hand))];

  it('finds the 16,432 preflop classes', () => {
    const map = buildClassMap([]);
    expect(map.reps).toHaveLength(16_432);
    expect(map.classOf.every((c) => c >= 0)).toBe(true);
    expect(classOf(map, 'AsKsQh2h')).toBe(classOf(map, 'AdKdQc2c'));
    expect(classOf(map, 'AsKsQh2h')).not.toBe(classOf(map, 'AsKhQs2h'));
    expect(handOfCombo(map.reps[classOf(map, 'AdAc7d2c') as number] as number)).toEqual(
      parseHand('AsAh7s2h'),
    );
  });

  it('only merges suits the board cannot tell apart', () => {
    const map = buildClassMap(parseCards('Ks7s2s'));
    expect(classOf(map, 'AhQh3d4c')).toBe(classOf(map, 'AdQd3c4h'));
    expect(classOf(map, 'AsQs3d4c')).not.toBe(classOf(map, 'AhQh3d4c'));
    expect(classOf(map, 'KsQs3d4c')).toBe(-1);
    expect(map.classOf.filter((c) => c >= 0)).toHaveLength(211_876);
    expect(map.reps.length).toBeLessThan(60_000);
  });

  it('keeps flop, turn and river suits apart', () => {
    // Both boards hold the same cards, but swapping h/d would move the turn card onto the flop.
    const map = buildClassMap(parseCards('Kh7s2c Kd'));
    expect(classOf(map, 'AhQh3s4c')).not.toBe(classOf(map, 'AdQd3s4c'));
    expect(boardKey(parseCards('2c7sKh Kd'))).toBe(boardKey(parseCards('Kh7s2c Kd')));
    expect(boardKey(parseCards('Kd7s2c Kh'))).not.toBe(boardKey(parseCards('Kh7s2c Kd')));
  });
});
