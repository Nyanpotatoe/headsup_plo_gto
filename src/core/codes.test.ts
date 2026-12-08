import { describe, expect, it } from 'vitest';
import { fullDeck, parseCards } from './cards';
import { cardCode, codeCard, toCodes, toDistinctCodes } from './codes';
import type { Card } from './types';

describe('card codes', () => {
  it('numbers the deck 0..51 and back', () => {
    expect(fullDeck().map(cardCode)).toEqual(Array.from({ length: 52 }, (_, i) => i));
    expect(fullDeck().every((card) => codeCard(cardCode(card)) === card)).toBe(true);
    expect(Array.from(toCodes(parseCards('2c2sAs')))).toEqual([0, 3, 51]);
  });

  it('rejects unknown and duplicate cards', () => {
    expect(() => cardCode('1x' as Card)).toThrow(/invalid card/);
    expect(() => codeCard(52)).toThrow(/invalid card code/);
    expect(() => toDistinctCodes(parseCards('AsAs'))).toThrow(/duplicate/);
    expect(toDistinctCodes(parseCards('AsAh'))).toHaveLength(2);
  });
});
