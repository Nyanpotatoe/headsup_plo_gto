import { categorizePostflop, categorizePreflop, rankValue, sortByRankDesc } from '@/core';
import type {
  Board,
  DrawTag,
  Hand,
  MadeHandClass,
  PostflopCategory,
  PreflopTag,
  Rank,
} from '@/core';
import type { HandFeatures } from './models/types';

const MADE_STRENGTH: Readonly<Record<MadeHandClass, number>> = {
  'straight-flush': 0.99,
  quads: 0.97,
  'full-house': 0.92,
  flush: 0.84,
  straight: 0.78,
  set: 0.74,
  trips: 0.66,
  'two-pair': 0.54,
  overpair: 0.44,
  'top-pair': 0.36,
  'middle-pair': 0.27,
  'bottom-pair': 0.22,
  underpair: 0.2,
  'ace-high': 0.12,
  'no-made-hand': 0.07,
};

const DRAW_BONUS: Readonly<Record<DrawTag, number>> = {
  'nut-flush-draw': 0.18,
  'flush-draw': 0.12,
  wrap: 0.2,
  'open-ender': 0.12,
  gutshot: 0.06,
  'backdoor-flush-draw': 0.03,
  'backdoor-straight-draw': 0.02,
};

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** High cards, pairs, suitedness and connectedness, in roughly that order of importance. */
function preflopStrength(hand: Hand): number {
  const sorted = sortByRankDesc(hand);
  const values = sorted.map((c) => rankValue(c[0] as Rank));
  let score = 0;
  for (const v of values) score += ((v - 2) / 12) * 0.1;

  let pairs = 0;
  for (let i = 0; i < 3; i++) {
    const high = values[i] ?? 0;
    const gap = high - (values[i + 1] ?? 0);
    if (gap === 0) {
      // A third card of a rank is nearly dead in Omaha.
      if (values[i - 1] === high) score -= 0.15;
      else score += pairs++ === 0 ? 0.08 + ((high - 2) / 12) * 0.2 : 0.05;
    } else if (gap <= 4) {
      score += (5 - gap) * 0.015;
    }
  }

  for (const suit of new Set(sorted.map((c) => c[1]))) {
    const suited = sorted.filter((c) => c[1] === suit);
    if (suited.length < 2) continue;
    score += suited[0]?.[0] === 'A' ? 0.1 : 0.06;
    score -= (suited.length - 2) * 0.03;
  }
  return clamp01(score);
}

function postflopStrength({ made, isNuts, draws }: PostflopCategory): number {
  let score = MADE_STRENGTH[made];
  for (const draw of draws) score += DRAW_BONUS[draw] * (1 - MADE_STRENGTH[made]);
  return clamp01(isNuts ? Math.max(score, 0.97) : score);
}

/** `preflopTags` may be passed in when the caller has already categorized the hole cards. */
export function computeFeatures(
  hand: Hand,
  board: Board,
  preflopTags: readonly PreflopTag[] = categorizePreflop(hand),
): HandFeatures {
  if (board.length < 3) return { strength: preflopStrength(hand), preflopTags, postflop: null };
  const postflop = categorizePostflop(hand, board);
  return { strength: postflopStrength(postflop), preflopTags, postflop };
}
