import { describe, expect, it } from 'vitest';
import { createRng, hashString } from './rng';

const take = (seed: number | string, n = 5) => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
};

describe('hashString', () => {
  it('is a stable uint32 (FNV-1a)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('hu-100')).not.toBe(hashString('hu-101'));
  });
});

describe('createRng', () => {
  it('is deterministic per seed', () => {
    expect(take(42)).toEqual(take(42));
    expect(take('session')).toEqual(take('session'));
    expect(take(1)).not.toEqual(take(2));
    expect(take('abc')).toEqual(take(hashString('abc')));
  });

  it('matches the reference mulberry32 sequence, so saved seeds stay reproducible', () => {
    const [first] = take(0, 1);
    expect(first).toBeCloseTo(0.26642920868471265, 12);
  });

  it('stays within bounds', () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const x = rng.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect([0, 1, 2]).toContain(rng.int(3));
      expect(['a', 'b']).toContain(rng.pick(['a', 'b']));
    }
  });

  it('draws indices proportionally to weight and skips zeros', () => {
    const rng = createRng(3);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 10_000; i++) {
      const idx = rng.weightedIndex([0, 1, 3, 0]);
      counts[idx] = (counts[idx] ?? 0) + 1;
    }
    expect(counts[0]).toBe(0);
    expect(counts[3]).toBe(0);
    expect((counts[2] ?? 0) / 10_000).toBeCloseTo(0.75, 1);
  });

  it('rejects invalid input', () => {
    const rng = createRng(1);
    expect(() => rng.int(0)).toThrow();
    expect(() => rng.int(1.5)).toThrow();
    expect(() => rng.pick([])).toThrow();
    expect(() => rng.weightedIndex([0, 0])).toThrow();
    expect(() => rng.weightedIndex([1, -1])).toThrow();
  });
});
