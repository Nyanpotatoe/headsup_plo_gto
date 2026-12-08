/*
 * Preflop hand quality and equity.
 *
 * Constants:
 *  TAG_BONUS        added to `features.strength` to get a preflop score: what the tags say about
 *                   playability that the card-by-card strength misses.
 *  SCORE_QUANTILES  the score at every 5th percentile of all 270,725 combos, so a score can be read
 *                   as "better than this share of hands". Re-measure if strength or the bonuses move.
 *  EQUITY           all-in equity against a random hand, by percentile.
 *  LEVEL_SHIFT      equity lost against the stronger range behind each further preflop raise
 *                   (index = raises made so far: none, open, 3-bet, 4-bet, 5-bet).
 *  ACES_EQUITY      floor for AAxx, which also loses only ACES_SHIFT_SHARE of LEVEL_SHIFT.
 */
import type { PreflopTag } from '@/core';
import type { HandFeatures } from './types';
import { interpolate } from './heuristicMath';

const TAG_BONUS: Readonly<Partial<Record<PreflopTag, number>>> = {
  AAxx: 0.22,
  KKxx: 0.07,
  QQxx: 0.03,
  'double-suited': 0.06,
  rundown: 0.09,
  broadway: 0.05,
  'ace-suited': 0.02,
  dangler: -0.08,
  rainbow: -0.04,
  monotone: -0.04,
  trips: -0.08,
};

export const SCORE_QUANTILES: readonly number[] = [
  -0.2, 0.2067, 0.245, 0.2733, 0.2917, 0.3083, 0.3233, 0.3383, 0.3533, 0.37, 0.3867, 0.405, 0.4233,
  0.4433, 0.465, 0.49, 0.5217, 0.56, 0.615, 0.7267, 1.3933,
];

const PERCENTILES: readonly number[] = SCORE_QUANTILES.map((_, i) => i / 20);

const EQUITY_AT: readonly number[] = [0, 0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 1];
const EQUITY: readonly number[] = [0.3, 0.37, 0.41, 0.45, 0.49, 0.535, 0.575, 0.62, 0.68];
const LEVEL_SHIFT: readonly number[] = [0, 0.007, 0.06, 0.1, 0.13];
const ACES_EQUITY = 0.65;
const ACES_SHIFT_SHARE = 0.4;

export function preflopScore({ strength, preflopTags }: HandFeatures): number {
  let score = strength;
  for (let i = 0; i < preflopTags.length; i++) {
    score += TAG_BONUS[preflopTags[i] as PreflopTag] ?? 0;
  }
  return score;
}

export const preflopPercentile = (score: number): number =>
  interpolate(SCORE_QUANTILES, PERCENTILES, score);

/** Equity estimate against the range that has made `raises` preflop raises between the players. */
export function preflopEquity(features: HandFeatures, raises: number): number {
  const equity = interpolate(EQUITY_AT, EQUITY, preflopPercentile(preflopScore(features)));
  const shift = LEVEL_SHIFT[Math.min(raises, LEVEL_SHIFT.length - 1)] as number;
  if (!features.preflopTags.includes('AAxx')) return equity - shift;
  return Math.max(equity, ACES_EQUITY) - shift * ACES_SHIFT_SHARE;
}
