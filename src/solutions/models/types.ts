import type { Hand, PostflopCategory, PreflopTag } from '@/core';
import type { NodeState, SpotConfig } from '../types';

export interface HandFeatures {
  /** 0..1 rough hand strength for this street; provider fills via `computeFeatures`. */
  strength: number;
  preflopTags: readonly PreflopTag[];
  postflop: PostflopCategory | null;
}

export interface ModelContext {
  spot: SpotConfig;
  node: NodeState; // node.toAct is the player deciding
  hand: Hand;
  /** Precomputed by the provider per (node, hand) so models stay fast. */
  features: HandFeatures;
}

/**
 * The engine calls `decide` once per suit-isomorphism class and shares the result with every combo
 * in it, so a model must not favour particular suits: relabelling suits in a way that leaves the
 * dealt streets unchanged must not change its answer.
 */
export interface StrategyModel {
  readonly id: string;
  decide(ctx: ModelContext): { freqs: number[]; evs: number[] };
}
