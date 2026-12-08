import { categorizePostflop, categorizePreflop, matchesMatrixSelection } from '@/core';
import type {
  Board,
  Card,
  DrawTag,
  Hand,
  MadeHandClass,
  MatrixSelection,
  PreflopTag,
} from '@/core';
import type { HandFeatures } from './models/types';

/**
 * A hand filter that survives `postMessage`. All given fields must match; within `preflopTags`,
 * `made` and `draws`, matching any one of the listed values is enough.
 */
export interface HandFilterSpec {
  /** Ranks the hand must hold, counting repeats: 'AA' needs two aces. */
  containsRanks?: string;
  containsCards?: readonly Card[];
  preflopTags?: readonly PreflopTag[];
  made?: readonly MadeHandClass[];
  draws?: readonly DrawTag[];
  matrix?: MatrixSelection;
  minWeight?: number;
}

/** What the filter needs to know about a hand, computed only if a field asks for it. */
export interface HandTraits {
  features: () => Pick<HandFeatures, 'preflopTags' | 'postflop'>;
  inMatrix: (selection: MatrixSelection) => boolean;
}

function holdsRanks(hand: Hand, ranks: string): boolean {
  const left: string[] = hand.map((c) => c[0] as string);
  return [...ranks.toUpperCase()].every((rank) => {
    const i = left.indexOf(rank);
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}

const anyOf = <T>(wanted: readonly T[] | undefined, held: () => readonly T[]): boolean =>
  !wanted?.length || held().some((value) => wanted.includes(value));

export function matchesTraits(
  hand: Hand,
  spec: HandFilterSpec,
  weight: number,
  traits: HandTraits,
): boolean {
  const { containsRanks, containsCards, matrix, minWeight } = spec;
  if (minWeight !== undefined && weight < minWeight) return false;
  if (containsRanks && !holdsRanks(hand, containsRanks)) return false;
  if (containsCards && !containsCards.every((c) => hand.includes(c))) return false;
  if (matrix && !traits.inMatrix(matrix)) return false;
  return (
    anyOf(spec.preflopTags, () => traits.features().preflopTags) &&
    anyOf(spec.made, () => {
      const postflop = traits.features().postflop;
      return postflop ? [postflop.made] : [];
    }) &&
    anyOf(spec.draws, () => traits.features().postflop?.draws ?? [])
  );
}

/** `weight` only matters to `spec.minWeight`. */
export function matchesFilter(hand: Hand, board: Board, spec: HandFilterSpec, weight = 1): boolean {
  return matchesTraits(hand, spec, weight, {
    features: () => ({
      preflopTags: categorizePreflop(hand),
      postflop: board.length >= 3 ? categorizePostflop(hand, board) : null,
    }),
    inMatrix: (selection) => matchesMatrixSelection(hand, selection),
  });
}
