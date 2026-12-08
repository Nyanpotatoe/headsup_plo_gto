import { describe, expect, it } from 'vitest';
import { combineStats } from './groupStats';
import { testStat } from './testActions';

describe('combineStats', () => {
  it('weights frequencies and EV by combos', () => {
    const merged = combineStats('AK', [
      { ...testStat('AKs', 1, [1, 0]), ev: 4 },
      { ...testStat('AKo', 3, [0, 1]), ev: 0 },
    ]);
    expect(merged).toEqual({ key: 'AK', combos: 4, freqs: [0.25, 0.75], ev: 1 });
  });

  it('is all zeros for an empty range', () => {
    expect(combineStats('x', [testStat('a', 0, [1, 0])])).toMatchObject({
      combos: 0,
      freqs: [0, 0],
      ev: 0,
    });
    expect(combineStats('x', []).freqs).toEqual([]);
  });
});
