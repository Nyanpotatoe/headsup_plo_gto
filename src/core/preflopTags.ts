import { cardCode } from './codes';
import type { Card, Hand, PreflopTag } from './types';

const ACE = 12;
const TEN = 8;
/** Rank distance from which two cards no longer work together. */
const UNCONNECTED_GAP = 4;
const RUNDOWN_SPAN = 4;

interface HoleCard {
  readonly rank: number;
  readonly suit: number;
}

/** Rank distance, letting the ace also sit below the deuce. */
function gap(a: number, b: number): number {
  const direct = Math.abs(a - b);
  if (a === ACE) return Math.min(direct, b + 1);
  if (b === ACE) return Math.min(direct, a + 1);
  return direct;
}

function isRundown(ranks: readonly number[]): boolean {
  if (new Set(ranks).size !== 4) return false;
  const span = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
  return (
    span(ranks) <= RUNDOWN_SPAN || span(ranks.map((r) => (r === ACE ? -1 : r))) <= RUNDOWN_SPAN
  );
}

/** Exactly one card that is far from every other rank and shares neither rank nor suit. */
function hasDangler(cards: readonly HoleCard[]): boolean {
  const loose = cards.filter((card) =>
    cards.every(
      (other) =>
        other === card ||
        (other.suit !== card.suit && gap(card.rank, other.rank) >= UNCONNECTED_GAP),
    ),
  );
  return loose.length === 1;
}

/** Occurrences of each value, largest first. */
function groupSizes(values: readonly number[]): number[] {
  return [...new Set(values)]
    .map((value) => values.filter((v) => v === value).length)
    .sort((a, b) => b - a);
}

/** All tags that apply, in PreflopTag declaration order. */
export function categorizePreflop(hand: Hand): PreflopTag[] {
  const cards = hand.map((card: Card): HoleCard => {
    const code = cardCode(card);
    return { rank: code >> 2, suit: code & 3 };
  });
  const ranks = cards.map((c) => c.rank);
  const countOf = (rank: number) => ranks.filter((r) => r === rank).length;
  const [mostRanks = 0, nextRanks = 0] = groupSizes(ranks);
  const suitSizes = groupSizes(cards.map((c) => c.suit));

  const checks: readonly (readonly [PreflopTag, boolean])[] = [
    ['AAxx', countOf(ACE) >= 2],
    ['KKxx', countOf(ACE - 1) >= 2],
    ['QQxx', countOf(ACE - 2) >= 2],
    ['pair', mostRanks === 2 && nextRanks < 2],
    ['two-pair', mostRanks === 2 && nextRanks === 2],
    ['double-suited', suitSizes[0] === 2 && suitSizes[1] === 2],
    ['single-suited', suitSizes[0] === 2 && suitSizes.length === 3],
    ['three-suited', suitSizes[0] === 3],
    ['rainbow', suitSizes.length === 4],
    ['monotone', suitSizes.length === 1],
    ['rundown', isRundown(ranks)],
    ['broadway', ranks.every((r) => r >= TEN)],
    [
      'ace-suited',
      cards.some((a) => a.rank === ACE && cards.some((b) => b !== a && b.suit === a.suit)),
    ],
    ['dangler', hasDangler(cards)],
    ['trips', mostRanks >= 3],
  ];
  return checks.filter(([, applies]) => applies).map(([tag]) => tag);
}
