/* Seeded sampling of hands from weighted ranges, and of board cards. */
import { fullDeck, removeDead } from '@/core';
import { useOpponentStore } from '@/engine/profileStore';
import type { Card, Hand, Player } from '@/core';
import { assert } from '@/lib';
import type { Rng } from '@/lib';
import type { ActionPath, SolutionProvider } from '@/solutions';

export interface WeightedEntry {
  hand: Hand;
  weight: number;
}

/** A range prepared for repeated draws: preflop ranges hold 270k combos. */
export interface Sampler {
  hands: readonly Hand[];
  /** Running total of the weights, aligned to `hands`. */
  cumulative: Float64Array;
}

export function createSampler(range: readonly WeightedEntry[]): Sampler {
  const hands: Hand[] = [];
  const cumulative = new Float64Array(range.length);
  let total = 0;
  for (const { hand, weight } of range) {
    if (!(weight > 0)) continue;
    total += weight;
    cumulative[hands.length] = total;
    hands.push(hand);
  }
  return { hands, cumulative: cumulative.subarray(0, hands.length) };
}

export function drawHand({ hands, cumulative }: Sampler, rng: Rng): Hand {
  assert(hands.length > 0, 'cannot deal from an empty range');
  const target = rng.next() * (cumulative[hands.length - 1] as number);
  let low = 0;
  let high = hands.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((cumulative[mid] as number) > target) high = mid;
    else low = mid + 1;
  }
  return hands[low] as Hand;
}

export const collides = (a: readonly Card[], b: readonly Card[]): boolean =>
  a.some((card) => b.includes(card));

const MAX_REDRAWS = 500;

/** The hands of `sampler` that share no card with `dead`, with their original weights. */
function without(sampler: Sampler, dead: Hand): Sampler {
  const { hands, cumulative } = sampler;
  return createSampler(
    hands.flatMap((hand, i) =>
      collides(hand, dead)
        ? []
        : [{ hand, weight: (cumulative[i] as number) - (i ? (cumulative[i - 1] as number) : 0) }],
    ),
  );
}

/**
 * Two hands without a shared card. Redrawing both on a collision keeps the joint distribution
 * right; the filtered fallback only matters for ranges so narrow that almost every pair collides.
 */
export function dealHands(
  hero: Sampler,
  villain: Sampler,
  rng: Rng,
): { hero: Hand; villain: Hand } {
  for (let i = 0; i < MAX_REDRAWS; i++) {
    const mine = drawHand(hero, rng);
    const theirs = drawHand(villain, rng);
    if (!collides(mine, theirs)) return { hero: mine, villain: theirs };
  }
  for (const mine of hero.hands) {
    const rest = without(villain, mine);
    if (rest.hands.length > 0) return { hero: mine, villain: drawHand(rest, rng) };
  }
  throw new Error('the two ranges cannot be dealt without sharing a card');
}

export function drawCards(count: number, dead: readonly Card[], rng: Rng): Card[] {
  const deck = removeDead(fullDeck(), dead);
  assert(count <= deck.length, `cannot draw ${count} cards from ${deck.length}`);
  return Array.from({ length: count }, () => deck.splice(rng.int(deck.length), 1)[0] as Card);
}

const cache = new WeakMap<SolutionProvider, Map<string, Promise<Sampler>>>();

/** A drill deals from the same two ranges every hand, so they are fetched once per provider. */
export function loadSampler(
  provider: SolutionProvider,
  spotId: string,
  path: ActionPath,
  player: Player,
): Promise<Sampler> {
  let samplers = cache.get(provider);
  if (!samplers) cache.set(provider, (samplers = new Map()));
  // The engine's ranges depend on the exploiting seat and the opponent profile.
  const { heroSeat, profile } = useOpponentStore.getState();
  const key = JSON.stringify([spotId, path, player, heroSeat, profile]);
  let sampler = samplers.get(key);
  if (!sampler) {
    sampler = provider.getRange(spotId, path, player).then(createSampler);
    samplers.set(key, sampler);
    sampler.catch(() => samplers.delete(key));
  }
  return sampler;
}
