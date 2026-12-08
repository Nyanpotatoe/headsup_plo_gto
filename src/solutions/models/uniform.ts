import type { StrategyModel } from './types';

/** Plays every action equally often at EV 0. The fallback model, and a predictable one for tests. */
export const UniformModel: StrategyModel = {
  id: 'uniform',
  decide({ node }) {
    const n = node.actions.length;
    return { freqs: new Array<number>(n).fill(1 / n), evs: new Array<number>(n).fill(0) };
  },
};
