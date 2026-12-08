// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib';
import { fullDeck } from './cards';
import { toCodes } from './codes';
import { evaluate5, evaluateOmaha, evaluateOmahaCodes } from './evaluator';
import type { Card, Hand } from './types';

const DEALS = 4096;

function randomDeals() {
  const rng = createRng('core-benchmark');
  return Array.from({ length: DEALS }, () => {
    const deck = fullDeck();
    const cards = Array.from({ length: 9 }, () => deck.splice(rng.int(deck.length), 1)).flat();
    const hand = cards.slice(0, 4) as unknown as Hand;
    const board: Card[] = cards.slice(4);
    return { hand, board, handCodes: toCodes(hand), boardCodes: toCodes(board) };
  });
}

function measure(label: string, calls: number, run: (i: number) => number): number {
  let sink = 0;
  const start = performance.now();
  for (let i = 0; i < calls; i++) sink ^= run(i & (DEALS - 1));
  const perSecond = calls / ((performance.now() - start) / 1000);
  console.log(`${label}: ${Math.round(perSecond).toLocaleString('en-US')}/s (${sink & 1})`);
  return perSecond;
}

/* Timing assertions are machine dependent, so this runs only on demand: VITE_BENCH=1 npm test */
describe.skipIf(!import.meta.env.VITE_BENCH)('core benchmarks', () => {
  it('evaluates at least 300k Omaha hands per second', () => {
    const deals = randomDeals();
    const deal = (i: number) => deals[i]!;
    measure('evaluate5', 2_000_000, (i) => evaluate5(deal(i).board));
    measure('evaluateOmahaCodes', 1_000_000, (i) =>
      evaluateOmahaCodes(deal(i).handCodes, deal(i).boardCodes),
    );
    const rate = measure('evaluateOmaha', 1_000_000, (i) =>
      evaluateOmaha(deal(i).hand, deal(i).board),
    );
    expect(rate).toBeGreaterThan(300_000);
  }, 60_000);
});
