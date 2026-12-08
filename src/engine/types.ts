/*
 * Types shared by the engine client and the engine UI.
 * Field names mirror the Rust structs in engine/src/api.rs and runout.rs, in camelCase.
 */
import type { Board, Hand } from '@/core';

/** Index order of every 9-entry category array (engine `eval::category`). */
export const HAND_CATEGORIES = [
  'high-card',
  'pair',
  'two-pair',
  'trips',
  'straight',
  'flush',
  'full-house',
  'quads',
  'straight-flush',
] as const;

/** Order of `PreflopStats.pNutsByCat`. */
export const NUT_CATEGORIES = ['straight', 'flush', 'full-house-or-better', 'trips-or-lower'] as const;

/** Order of `PreflopStats.tiers`: equity vs the top 5, 10, 20, 35, 50, 75% of hands. */
export const TIER_FRACTIONS = [0.05, 0.1, 0.2, 0.35, 0.5, 0.75] as const;

export interface EngineInfo {
  schemaVersion: number;
  rows: number;
  seed: number;
  equityBoards: number;
  nutsBoards: number;
}

export interface PreflopStats {
  classId: number;
  multiplicity: number;
  eqRandom: number;
  tiers: readonly number[]; // 6, TIER_FRACTIONS order
  pNuts: number;
  pNutsByCat: readonly number[]; // 4, NUT_CATEGORIES order
}

export interface RunoutFeatures {
  runouts: number;
  eqNow: number;
  eqDeciles: readonly number[]; // 9: p10..p90
  eqVariance: number;
  pNuts: number;
  pCat: readonly number[]; // 9, HAND_CATEGORIES order
  eqGivenCat: readonly (number | null)[]; // 9; null when the category never occurs
  pNutsByCat: readonly number[]; // 9
  curStrengthPct: number | null; // flop and turn only
  nOutsNut: number | null; // turn only
  nOutsStrong: number | null; // turn only
  blockerDeltaEq: number;
}

export type Analysis =
  | { kind: 'preflop'; eqNow: number; boards: number }
  | { kind: 'postflop'; features: RunoutFeatures };

export interface AnalyzeRequest {
  hero: Hand;
  board: Board;
  /** Opponent weights, 270,725 entries indexed by combo id (src/solutions/combos.ts). */
  opponent: Float32Array;
}

export interface EngineClient {
  available: boolean;
  info(): Promise<EngineInfo>;
  preflop(hand: Hand): Promise<PreflopStats>;
  analyze(request: AnalyzeRequest): Promise<Analysis>;
  topRange(fraction: number): Promise<Float32Array>;
}

const unavailable = (): Promise<never> =>
  Promise.reject(new Error('Engine numbers are available in the desktop app.'));

/** Used in the browser build and as the context default. */
export const engineUnavailable: EngineClient = {
  available: false,
  info: unavailable,
  preflop: unavailable,
  analyze: unavailable,
  topRange: unavailable,
};
