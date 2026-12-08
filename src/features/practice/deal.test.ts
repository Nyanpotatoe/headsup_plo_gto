import { describe, expect, it, vi } from 'vitest';
import { parseHand } from '@/core';
import { createRng } from '@/lib';
import { createFixtureProvider } from '@/solutions';
import { collides, createSampler, dealHands, drawCards, drawHand, loadSampler } from './deal';

const a = parseHand('AsAhKsKh');
const b = parseHand('AsQdJdTd');
const c = parseHand('9c8c7c6c');
const d = parseHand('5d4d3d2d');

const sampler = (...entries: [typeof a, number][]) =>
  createSampler(entries.map(([hand, weight]) => ({ hand, weight })));

describe('drawHand', () => {
  it('never draws a zero-weight hand and follows the weights', () => {
    const range = sampler([a, 0], [c, 3], [d, 0], [b, 1], [a, 0]);
    const rng = createRng(7);
    const drawn = Array.from({ length: 4000 }, () => drawHand(range, rng));
    expect(new Set(drawn)).toEqual(new Set([c, b]));
    expect(drawn.filter((h) => h === c).length / drawn.length).toBeCloseTo(0.75, 1);
  });

  it('rejects an empty range', () => {
    expect(() => drawHand(sampler([a, 0]), createRng(1))).toThrow('empty range');
  });
});

describe('dealHands', () => {
  const range = sampler([a, 1], [b, 1], [c, 1], [d, 1]);

  it('never deals two hands sharing a card', () => {
    const rng = createRng('collisions');
    for (let i = 0; i < 500; i++) {
      const { hero, villain } = dealHands(range, range, rng);
      expect(collides(hero, villain)).toBe(false);
    }
  });

  it('is deterministic per seed', () => {
    const deals = (seed: string) => {
      const rng = createRng(seed);
      return Array.from({ length: 20 }, () => dealHands(range, range, rng));
    };
    expect(deals('9:1')).toEqual(deals('9:1'));
    expect(deals('9:1')).not.toEqual(deals('9:2'));
  });

  it('searches the ranges when random draws keep colliding', () => {
    const hero = sampler([a, 1]);
    const villain = sampler([b, 1e9], [c, 1]);
    expect(dealHands(hero, villain, createRng(1))).toEqual({ hero: a, villain: c });
    expect(() => dealHands(hero, sampler([b, 1]), createRng(1))).toThrow('without sharing');
  });
});

describe('drawCards', () => {
  it('draws distinct cards outside the dead ones, repeatably', () => {
    const dead = [...a, ...c];
    const cards = drawCards(44, dead, createRng(3));
    expect(new Set(cards).size).toBe(44);
    expect(collides(cards, dead)).toBe(false);
    expect(drawCards(3, dead, createRng(5))).toEqual(drawCards(3, dead, createRng(5)));
  });
});

describe('loadSampler', () => {
  it('fetches each range once and skips zero weights', async () => {
    const provider = createFixtureProvider();
    const getRange = vi.spyOn(provider, 'getRange');
    const first = await loadSampler(provider, 'fixture', ['r100'], 'SB');
    expect(await loadSampler(provider, 'fixture', ['r100'], 'SB')).toBe(first);
    expect(getRange).toHaveBeenCalledTimes(1);
    // The fixture's trash never opens.
    expect(first.hands.map((h) => h.join(''))).not.toContain('9c6d3s2h');
  });

  it('retries after a failure', async () => {
    const provider = createFixtureProvider();
    await expect(loadSampler(provider, 'nope', [], 'SB')).rejects.toThrow('unknown spot');
    await expect(loadSampler(provider, 'nope', [], 'SB')).rejects.toThrow('unknown spot');
  });
});
