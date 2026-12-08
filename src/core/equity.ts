import { assert, createRng, type Rng } from '@/lib';
import { toCodes, toDistinctCodes } from './codes';
import { bestOmahaValue, createOmahaBoard, loadBoard } from './omahaBoard';
import type { Board, Card, EquityResult, Hand, WeightedHand } from './types';

export interface EquityOptions {
  /** Monte Carlo samples. Ignored when the answer is enumerated exactly. */
  iterations?: number;
  seed?: number;
}

const DEFAULT_HAND_ITERATIONS = 20_000;
const DEFAULT_RANGE_ITERATIONS = 10_000;
const DEFAULT_SEED = 1;
const DECK_SIZE = 52;

function checkBoard(board: Board): void {
  const n = board.length;
  assert(n === 0 || (n >= 3 && n <= 5), `board must have 0, 3, 4 or 5 cards, got ${n}`);
}

function checkIterations(iterations: number): number {
  assert(Number.isInteger(iterations) && iterations > 0, `invalid iterations: ${iterations}`);
  return iterations;
}

/** Codes of every card not in `dead`. */
function liveDeck(dead: Uint8Array): Uint8Array {
  const gone = new Set(dead);
  return Uint8Array.from({ length: DECK_SIZE }, (_, code) => code).filter((c) => !gone.has(c));
}

/** Accumulates showdowns of hero against one villain on complete boards. */
function createTally() {
  const prepared = createOmahaBoard();
  let wins = 0;
  let ties = 0;
  let samples = 0;
  return {
    add(hero: Uint8Array, villain: Uint8Array, board: Uint8Array): void {
      loadBoard(prepared, board);
      const mine = bestOmahaValue(prepared, hero);
      const theirs = bestOmahaValue(prepared, villain);
      if (mine > theirs) wins++;
      else if (mine === theirs) ties++;
      samples++;
    },
    result(): EquityResult {
      const win = wins / samples;
      const tie = ties / samples;
      return { win, tie, equity: win + tie / 2, samples };
    },
  };
}

/** The board as 5 slots, the first `board.length` already filled. */
function openBoard(boardCodes: Uint8Array): Uint8Array {
  const full = new Uint8Array(5);
  full.set(boardCodes);
  return full;
}

/** Calls `visit` once for every way of filling the last one or two board slots (or none). */
function forEachRunout(
  deck: Uint8Array,
  board: Uint8Array,
  dealt: number,
  visit: () => void,
): void {
  if (dealt === board.length) {
    visit();
    return;
  }
  const lastSlot = dealt === board.length - 1;
  for (let i = 0; i < deck.length; i++) {
    board[dealt] = deck[i] as number;
    if (lastSlot) {
      visit();
      continue;
    }
    for (let j = i + 1; j < deck.length; j++) {
      board[dealt + 1] = deck[j] as number;
      visit();
    }
  }
}

/**
 * Exact on the flop, turn and river; seeded Monte Carlo preflop (20k samples by default).
 * equity = win + tie / 2.
 */
export function equityVsHand(
  hero: Hand,
  villain: Hand,
  board: Board,
  opts: EquityOptions = {},
): EquityResult {
  checkBoard(board);
  const codes = toDistinctCodes([...hero, ...villain, ...board]);
  const heroCodes = codes.slice(0, 4);
  const villainCodes = codes.slice(4, 8);
  const deck = liveDeck(codes);
  const full = openBoard(codes.slice(8));
  const tally = createTally();
  const showdown = () => tally.add(heroCodes, villainCodes, full);

  if (board.length > 0) {
    forEachRunout(deck, full, board.length, showdown);
    return tally.result();
  }
  const rng = createRng(opts.seed ?? DEFAULT_SEED);
  const iterations = checkIterations(opts.iterations ?? DEFAULT_HAND_ITERATIONS);
  for (let n = 0; n < iterations; n++) {
    // Partial Fisher-Yates: the first five deck slots become a uniform random runout.
    for (let i = 0; i < full.length; i++) {
      const j = i + rng.int(deck.length - i);
      const picked = deck[j] as number;
      deck[j] = deck[i] as number;
      deck[i] = picked;
      full[i] = picked;
    }
    showdown();
  }
  return tally.result();
}

interface SampledRange {
  /** Four card codes per villain hand. */
  readonly codes: Uint8Array;
  /** Running weight totals, one per hand. */
  readonly cumulative: Float64Array;
}

/** Drops hands that are weightless or collide with known cards. */
function prepareRange(range: readonly WeightedHand[], dead: ReadonlySet<Card>): SampledRange {
  const live = range.filter(({ hand, weight }) => {
    assert(Number.isFinite(weight) && weight >= 0, `invalid range weight: ${weight}`);
    return weight > 0 && !hand.some((card) => dead.has(card));
  });
  assert(live.length > 0, 'range has no hand that is possible against hero and board');
  const codes = new Uint8Array(live.length * 4);
  const cumulative = new Float64Array(live.length);
  let total = 0;
  live.forEach(({ hand, weight }, i) => {
    codes.set(toCodes(hand), i * 4);
    total += weight;
    cumulative[i] = total;
  });
  return { codes, cumulative };
}

/** Index of a hand drawn proportionally to its weight (binary search over running totals). */
function sampleIndex({ cumulative }: SampledRange, rng: Rng): number {
  const target = rng.next() * (cumulative[cumulative.length - 1] as number);
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((cumulative[middle] as number) > target) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Seeded Monte Carlo against a weighted range (10k samples by default). Range hands that share a
 * card with hero or board are ignored; it throws if none remain.
 */
export function equityVsRange(
  hero: Hand,
  range: readonly WeightedHand[],
  board: Board,
  opts: EquityOptions = {},
): EquityResult {
  checkBoard(board);
  const known = toDistinctCodes([...hero, ...board]);
  const heroCodes = known.slice(0, 4);
  const sampled = prepareRange(range, new Set<Card>([...hero, ...board]));
  const deck = liveDeck(known);
  const full = openBoard(known.slice(4));
  const used = new Uint8Array(DECK_SIZE);
  const rng = createRng(opts.seed ?? DEFAULT_SEED);
  const iterations = checkIterations(opts.iterations ?? DEFAULT_RANGE_ITERATIONS);
  const tally = createTally();

  for (let n = 0; n < iterations; n++) {
    const at = sampleIndex(sampled, rng) * 4;
    const villain = sampled.codes.subarray(at, at + 4);
    used.fill(0);
    for (const code of villain) used[code] = 1;
    for (let slot = board.length; slot < full.length;) {
      const code = deck[rng.int(deck.length)] as number;
      if (used[code]) continue;
      used[code] = 1;
      full[slot++] = code;
    }
    tally.add(heroCodes, villain, full);
  }
  return tally.result();
}
