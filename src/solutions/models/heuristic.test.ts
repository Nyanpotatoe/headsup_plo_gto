// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { categorizePreflop, fullDeck, parseHand, preflopClasses } from '@/core';
import type { Card, Hand } from '@/core';
import { createRng } from '@/lib';
import type { Rng } from '@/lib';
import { COMBO_COUNT, handOfCombo } from '../combos';
import { computeFeatures } from '../features';
import { getSpot } from '../spots';
import { applyStep, nodeAt, rootNode } from '../tree';
import { boardStep } from '../types';
import type { NodeState } from '../types';
import { HeuristicModel } from './heuristic';
import { DEFAULT_MODEL_ID, getModel } from './registry';

vi.setConfig({ testTimeout: 60_000 });

const spot = getSpot('hu-100');

const decide = (node: NodeState, hand: Hand) =>
  HeuristicModel.decide({ spot, node, hand, features: computeFeatures(hand, node.board) });

const freqOf = (node: NodeState, freqs: readonly number[], ids: RegExp): number =>
  node.actions.reduce((sum, a, i) => sum + (ids.test(a.id) ? (freqs[i] as number) : 0), 0);

function draw(rng: Rng, count: number, dead: readonly Card[]): Card[] {
  const deck = fullDeck().filter((c) => !dead.includes(c));
  return Array.from({ length: count }, () => deck.splice(rng.int(deck.length), 1)[0] as Card);
}

/** Every decision node met on seeded random walks through the tree. */
function randomNodes(walks: number): NodeState[] {
  const rng = createRng('heuristic-walks');
  const nodes: NodeState[] = [];
  for (let walk = 0; walk < walks; walk++) {
    let node = rootNode(spot);
    while (!node.terminal) {
      if (node.awaitingBoard) {
        const cards = draw(rng, node.board.length === 0 ? 3 : 1, node.board);
        node = applyStep(spot, node, boardStep(cards));
        continue;
      }
      nodes.push(node);
      const playable = node.actions.filter((a) => a.kind !== 'fold');
      node = applyStep(spot, node, rng.pick(playable).id);
    }
  }
  return nodes;
}

describe('registration', () => {
  it('is the default model', () => {
    expect(DEFAULT_MODEL_ID).toBe('heuristic');
    expect(getModel(DEFAULT_MODEL_ID)).toBe(HeuristicModel);
  });
});

describe('invariants', () => {
  it('holds over random contexts', () => {
    const rng = createRng('heuristic-hands');
    const broken: string[] = [];
    const nodes = randomNodes(150);
    expect(nodes.some((n) => n.street === 'river')).toBe(true);
    for (const node of nodes) {
      for (let i = 0; i < 4; i++) {
        const hand = draw(rng, 4, node.board) as unknown as Hand;
        const { freqs, evs } = decide(node, hand);
        const total = freqs.reduce((a, b) => a + b, 0);
        const bestEv = evs.indexOf(Math.max(...evs));
        const bestFreq = freqs.indexOf(Math.max(...freqs));
        const ok =
          freqs.length === node.actions.length &&
          evs.length === node.actions.length &&
          evs.every(Number.isFinite) &&
          freqs.every((f) => f === 0 || (f >= 0.02 && f <= 1)) &&
          Math.abs(total - 1) < 1e-9 &&
          // Equal EVs share a frequency, so either may be named.
          Math.abs((evs[bestFreq] as number) - (evs[bestEv] as number)) < 1e-9;
        if (!ok) broken.push(`${node.path.join('.')} ${hand.join('')}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('is deterministic and suit-blind', () => {
    const swap: Record<string, string> = { s: 'h', h: 'd', d: 'c', c: 's' };
    const relabel = (c: Card) => `${c[0]}${swap[c[1] as string]}` as Card;
    const rng = createRng('heuristic-suits');
    for (const node of randomNodes(40)) {
      const hand = draw(rng, 4, node.board) as unknown as Hand;
      const board = node.board.map(relabel);
      const mirrored = hand.map(relabel) as unknown as Hand;
      const result = decide(node, hand);
      expect(decide(node, hand)).toEqual(result);
      expect(decide({ ...node, board }, mirrored)).toEqual(result);
    }
  });
});

describe('preflop shape', () => {
  const classes = preflopClasses().map((c) => ({
    ...c,
    features: computeFeatures(c.representative, []),
  }));

  function aggregate(path: string[]) {
    const node = nodeAt(spot, path);
    const sums = node.actions.map(() => 0);
    for (const { representative: hand, features, combos } of classes) {
      const { freqs } = HeuristicModel.decide({ spot, node, hand, features });
      freqs.forEach((f, i) => (sums[i] = (sums[i] as number) + (f * combos) / COMBO_COUNT));
    }
    return Object.fromEntries(node.actions.map((a, i) => [a.id, sums[i] as number]));
  }

  const expectBetween = (value: number | undefined, low: number, high: number) => {
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  };

  it('opens wide from the small blind', () => {
    const root = aggregate([]);
    expectBetween(root.r100, 0.8, 0.9);
    expectBetween(root.c, 0.03, 0.15);
    expectBetween(root.f, 0.05, 0.1);
  });

  it('defends the big blind against a pot raise', () => {
    const facing = aggregate(['r100']);
    expectBetween(facing.r100, 0.12, 0.18);
    expectBetween(facing.f, 0.15, 0.25);
    expectBetween(facing.c, 0.57, 0.73);
  });

  it('never folds aces', () => {
    const aces = classes.filter((c) => c.features.preflopTags.includes('AAxx'));
    expect(aces.some((c) => c.features.preflopTags.includes('double-suited'))).toBe(true);
    const paths = [[], ['r100'], ['c', 'r100'], ['r100', 'r100'], ['r100', 'r100', 'r100']];
    paths.push(['r100', 'r100', 'r100', 'r100'], ['c', 'r100', 'r100']);
    let worst = 0;
    for (const path of paths) {
      const node = nodeAt(spot, path);
      for (const { representative: hand, features } of aces) {
        const { freqs } = HeuristicModel.decide({ spot, node, hand, features });
        worst = Math.max(worst, freqOf(node, freqs, /^f$/));
      }
    }
    expect(worst).toBe(0);
  });

  it('folds disconnected rainbow trash and raises premium hands', () => {
    const root = nodeAt(spot, []);
    const trash = decide(root, parseHand('Ts7h3d2c')).freqs;
    expect(freqOf(root, trash, /^f$/)).toBeGreaterThan(0.3);
    expect(freqOf(root, trash, /^r/)).toBeLessThan(0.1);
    for (const cards of ['AsAhKsKh', 'JsTh9s8h', 'AsKsQhJh']) {
      expect(categorizePreflop(parseHand(cards))).toContain('double-suited');
      expect(freqOf(root, decide(root, parseHand(cards)).freqs, /^r/)).toBeGreaterThan(0.9);
    }
  });
});

describe('postflop sanity', () => {
  const RIVERS = ['Ks7d2c 5h 9s', 'AhTh4h 7c 2d', '9h8h6c 6d 2s', 'QsJd4c 4h 3s'];

  const riverNode = (river: string, last: string[]): NodeState => {
    const [flop, turn, card] = river.split(' ');
    const path = ['r100', 'c', `board:${flop}`, 'x', 'x', `board:${turn}`, 'x', 'x'];
    return nodeAt(spot, [...path, `board:${card}`, ...last]);
  };

  /** The decisions of every `stride`-th combo that `wanted` accepts. */
  function sample(node: NodeState, stride: number, wanted: (h: Hand) => boolean) {
    const found: number[][] = [];
    for (let id = 0; id < COMBO_COUNT; id += stride) {
      const hand = handOfCombo(id);
      if (hand.some((c) => node.board.includes(c)) || !wanted(hand)) continue;
      found.push(decide(node, hand).freqs);
    }
    return found;
  }

  it.each(RIVERS)('bets the nuts when checked to on %s', (river) => {
    const node = riverNode(river, ['x']);
    const nuts = sample(node, 7, (h) => computeFeatures(h, node.board).postflop?.isNuts === true);
    expect(nuts.length).toBeGreaterThan(20);
    for (const freqs of nuts) expect(freqOf(node, freqs, /^(b|allin)/)).toBeGreaterThanOrEqual(0.7);
  });

  it.each(RIVERS)('folds pure air to a pot bet on %s', (river) => {
    const node = riverNode(river, ['b100']);
    const air = sample(node, 97, (h) => {
      const made = computeFeatures(h, node.board).postflop?.made;
      return made === 'no-made-hand' || made === 'ace-high';
    });
    expect(air.length).toBeGreaterThan(20);
    for (const freqs of air) expect(freqOf(node, freqs, /^f$/)).toBeGreaterThanOrEqual(0.8);
  });

  it('bluffs the nut flush blocker more than other air', () => {
    const node = riverNode('Jh8h4h 7c 2d', ['x']);
    const betting = (cards: string) => freqOf(node, decide(node, parseHand(cards)).freqs, /^b/);
    expect(betting('AhKd9c3s')).toBeGreaterThan(betting('AsKd9c3s') + 0.2);
  });

  it('lets checking ranges keep monsters that check-raise', () => {
    // BB called preflop, so leading the flop is betting into the raiser.
    const node = nodeAt(spot, ['r100', 'c', 'board:Ks7d2c']);
    const set = decide(node, parseHand('KhKd9s8s')).freqs;
    expect(freqOf(node, set, /^x$/)).toBeGreaterThan(0.1);
    const facing = nodeAt(spot, ['r100', 'c', 'board:Ks7d2c', 'x', 'b66']);
    expect(freqOf(facing, decide(facing, parseHand('KhKd9s8s')).freqs, /^r/)).toBeGreaterThan(0.3);
  });

  it('gives a big combo draw about even equity on the flop', () => {
    // A pot call is worth equity * 3 pots - 1 pot, scaled by what the draw realizes.
    const node = nodeAt(spot, ['r100', 'c', 'board:9h8h2c', 'b100']);
    const { evs } = decide(node, parseHand('AhJhTs7d'));
    expect(evs[1]).toBeGreaterThan(0);
    expect(evs[0]).toBe(0);
  });
});

/* Timing assertions are machine dependent, so this runs only on demand: VITE_BENCH=1 npm test */
describe.skipIf(!import.meta.env.VITE_BENCH)('heuristic benchmarks', () => {
  it('decides in about 2 microseconds', () => {
    for (const path of [[], ['r100'], ['r100', 'c', 'board:Ks7d2c', 'x', 'b66']]) {
      const node = nodeAt(spot, path);
      const rng = createRng('heuristic-bench');
      const contexts = Array.from({ length: 4096 }, () => {
        const hand = draw(rng, 4, node.board) as unknown as Hand;
        return { spot, node, hand, features: computeFeatures(hand, node.board) };
      });
      let sink = 0;
      const run = (calls: number) => {
        for (let i = 0; i < calls; i++) {
          sink += HeuristicModel.decide(contexts[i & 4095] as (typeof contexts)[number]).freqs
            .length;
        }
      };
      run(200_000);
      const start = performance.now();
      run(2_000_000);
      const micros = ((performance.now() - start) * 1000) / 2_000_000;
      console.log(`${node.street}: ${micros.toFixed(3)} us per decide (${sink & 1})`);
      expect(micros).toBeLessThan(2);
    }
  });
});
