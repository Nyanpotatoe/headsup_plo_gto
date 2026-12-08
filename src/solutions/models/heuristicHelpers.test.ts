// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseCards, parseHand } from '@/core';
import { computeFeatures } from '../features';
import { getSpot } from '../spots';
import { nodeAt } from '../tree';
import { clamp, interpolate, mixByEv } from './heuristicMath';
import { nodeTerms } from './heuristicNode';
import { blockerValue, boardTexture, postflopEquity } from './heuristicPostflop';
import type { PostflopStreet } from './heuristicPostflop';
import {
  SCORE_QUANTILES,
  preflopEquity,
  preflopPercentile,
  preflopScore,
} from './heuristicPreflop';

const spot = getSpot('hu-100');
const FLOP = ['r100', 'c', 'board:Ks7d2c'];

describe('math', () => {
  it('clamps and interpolates', () => {
    expect([clamp(-1, 0, 1), clamp(0.5, 0, 1), clamp(2, 0, 1)]).toEqual([0, 0.5, 1]);
    const xs = [0, 1, 3];
    const ys = [10, 20, 40];
    expect([-1, 0, 0.5, 2, 3, 9].map((x) => interpolate(xs, ys, x))).toEqual([
      10, 10, 15, 30, 40, 40,
    ]);
  });

  it('mixes close EVs and drops rare actions', () => {
    expect(mixByEv([1, 1], 0.1, 0.02)).toEqual([0.5, 0.5]);
    const [low, high, gone] = mixByEv([0.9, 1, 0], 0.1, 0.02) as [number, number, number];
    expect(high).toBeGreaterThan(low);
    expect(gone).toBe(0);
    expect(low + high).toBeCloseTo(1, 12);
    expect(mixByEv([-500, 500], 0.01, 0.02)).toEqual([0, 1]);
  });
});

describe('preflop', () => {
  const features = (cards: string) => computeFeatures(parseHand(cards), []);

  it('ranks hands by score and percentile', () => {
    const premium = preflopScore(features('AsAhKsKh'));
    const trash = preflopScore(features('Ks8h3d2c'));
    expect(premium).toBeGreaterThan(trash);
    expect(preflopPercentile(premium)).toBeGreaterThan(0.99);
    expect(preflopPercentile(trash)).toBeLessThan(0.15);
    expect(preflopPercentile(SCORE_QUANTILES[10] as number)).toBeCloseTo(0.5, 9);
  });

  it('loses equity against re-raising ranges, aces less so', () => {
    const middle = features('Ts9s5h4d');
    const aces = features('AsAh7d2c');
    for (let raises = 1; raises < 4; raises++) {
      expect(preflopEquity(middle, raises + 1)).toBeLessThan(preflopEquity(middle, raises));
    }
    expect(preflopEquity(aces, 0)).toBeGreaterThanOrEqual(0.65);
    expect(preflopEquity(aces, 9)).toBeGreaterThan(0.55);
  });
});

describe('board texture', () => {
  const texture = (cards: string) => boardTexture(parseCards(cards));

  it('reads flush, pair and straight boards', () => {
    expect(texture('Ks7d2c')).toMatchObject({
      flushSuit: null,
      flushBlocker: null,
      pairBlocker: null,
      straightPossible: false,
    });
    expect(texture('AhTh4h')).toMatchObject({ flushSuit: 'h', flushBlocker: 'K' });
    expect(texture('9h8h6c')).toMatchObject({ flushSuit: null, straightPossible: true });
    expect(texture('Ad3s5c').straightPossible).toBe(true);
    expect(texture('QsQd4c').pairBlocker).toBe('Q');
    expect(texture('9h8h6c').wetness).toBeGreaterThan(texture('Ks7d2c').wetness);
    expect(texture('9h8h6h5h2c').wetness).toBeLessThanOrEqual(1);
    expect(() => texture('Ks7d')).toThrow('at least a flop');
  });

  it('values blockers', () => {
    const flush = texture('AhTh4h');
    expect(blockerValue(parseHand('Kh9s8d2c'), flush)).toBe(1);
    expect(blockerValue(parseHand('Kh9h8d2c'), flush)).toBe(0);
    expect(blockerValue(parseHand('Qh9s8d2c'), flush)).toBe(0);
    expect(blockerValue(parseHand('Qh9s8d2c'), texture('QsQd4c'))).toBe(0.5);
  });
});

describe('postflop equity', () => {
  function equity(cards: string, board: string) {
    const parsed = parseCards(board);
    const street = (['flop', 'turn', 'river'] as const)[parsed.length - 3] as PostflopStreet;
    const features = computeFeatures(parseHand(cards), parsed);
    return {
      ...postflopEquity(features, boardTexture(parsed), street, { equity: 0, drawShare: 0 }),
    };
  }

  it('puts nuts high and air low', () => {
    expect(equity('KhKd9s8s', 'Ks7d2c').equity).toBeGreaterThan(0.9);
    expect(equity('8s6s4d3c', 'Ks7d2c5h9s').equity).toBeGreaterThan(0.95);
    expect(equity('Th8d4s3c', 'AsKsQs2d2h').equity).toBeLessThan(0.1);
  });

  it('gives big draws about even money on the flop, less on the turn', () => {
    const flop = equity('AhJhTs7d', '9h8h2c');
    expect(flop.equity).toBeGreaterThanOrEqual(0.45);
    expect(flop.equity).toBeLessThanOrEqual(0.55);
    expect(flop.drawShare).toBeGreaterThan(0.8);
    expect(equity('AhJhTs7d', '9h8h2c3s').equity).toBeLessThan(flop.equity);
    expect(equity('AhJhTs7d', '9h8h2c3s4d').drawShare).toBe(0);
  });

  it('adds a little for backdoors and marks down made hands on wet boards', () => {
    expect(equity('AsQs8d3c', 'Js7s2h').equity).toBeGreaterThan(
      equity('AsQh8d3c', 'Js7s2h').equity,
    );
    expect(equity('KsKd5c4c', 'Kh9h7h').equity).toBeLessThan(equity('KsKd5c4c', 'Kh9d2s').equity);
    expect(equity('JcTd4s3s', '9h8h7h').equity).toBeLessThan(equity('JcTd4s3s', '9h8d7s').equity);
  });
});

describe('node terms', () => {
  it('prices a call and a raise', () => {
    const terms = nodeTerms(nodeAt(spot, ['r100']));
    expect(terms).toMatchObject({ pot: 4, toCall: 2, raises: 1, texture: null });
    const [fold, call, raise] = terms.actions;
    expect(fold?.kind).toBe('fold');
    expect(call).toMatchObject({ kind: 'passive', chips: 2, calledPot: 6, realization: 0.85 });
    expect(raise).toMatchObject({ kind: 'aggressive', chips: 8, calledPot: 18 });
    expect(nodeTerms(nodeAt(spot, ['r100']))).not.toBe(terms);
  });

  it('is cached per node object', () => {
    const node = nodeAt(spot, FLOP);
    expect(nodeTerms(node)).toBe(nodeTerms(node));
  });

  it('discounts the limp and betting into the aggressor, and rewards trapping', () => {
    expect(nodeTerms(nodeAt(spot, [])).actions[1]?.realization).toBeLessThan(0.85);
    const donk = nodeTerms(nodeAt(spot, FLOP));
    const stab = nodeTerms(nodeAt(spot, [...FLOP, 'x']));
    expect(donk.actions[0]?.trap).toBeGreaterThan(0);
    expect(stab.actions[0]?.trap).toBe(0);
    expect(donk.actions[1]?.foldEquity).toBeLessThan(stab.actions[1]?.foldEquity ?? 0);
  });

  it('realizes in full once nobody can bet again', () => {
    const river = [...FLOP, 'x', 'x', 'board:5h', 'x', 'x', 'board:9s', 'x', 'b100'];
    const facing = nodeTerms(nodeAt(spot, river));
    expect(facing.actions[1]).toMatchObject({ realization: 1, drawPrice: 0 });
    expect(facing.facingGamma).toBeGreaterThan(1);
    const allIn = ['r100', 'r100', 'r100', 'r100'];
    const jam = [...allIn, 'c', 'board:Ks7d2c', 'allin'];
    expect(nodeTerms(nodeAt(spot, jam)).actions[1]?.realization).toBe(1);
  });
});
