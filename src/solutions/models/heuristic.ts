/*
 * The mock strategy: plausible, internally consistent heads-up PLO play, not GTO. Each action gets
 * an EV estimate first and frequencies follow from the EVs, so the most frequent action is always
 * the best one and Practice grades agree with what Study shows.
 *
 * EV formulas and node constants: heuristicNode.ts. Equity: heuristicPreflop.ts and
 * heuristicPostflop.ts. Constants:
 *  TEMPERATURE    softmax temperature in pots: EVs this close mix.
 *  FREQ_FLOOR     rarer actions are removed and the rest renormalized.
 *  ACES_CALL      AAxx facing a preflop bet is worth at least this many pots as a call. It exceeds
 *                 TEMPERATURE * ln(1 / FREQ_FLOOR), so aces never fold preflop.
 *  BLUFF_BLOCKER  extra fold equity for a worthless hand holding the key blocker.
 *  TRAP_RANGE     equity from which trapping starts to pay, and the further equity for its full value.
 *  DRAW_SOFTENS   how much of the "villain only continues with better" exponent a pure draw
 *                 ignores, since its outs stay good against strong hands.
 */
import { assert } from '@/lib';
import { clamp, mixByEv } from './heuristicMath';
import { nodeTerms } from './heuristicNode';
import type { ActionTerms, NodeTerms } from './heuristicNode';
import { blockerValue, postflopEquity } from './heuristicPostflop';
import type { EquityEstimate, PostflopStreet } from './heuristicPostflop';
import { preflopEquity } from './heuristicPreflop';
import type { ModelContext, StrategyModel } from './types';

const TEMPERATURE = 0.04;
const FREQ_FLOOR = 0.02;
const ACES_CALL = 0.2;
const BLUFF_BLOCKER = 0.13;
const DRAW_SOFTENS = 0.75;
const TRAP_RANGE = [0.72, 0.2] as const;

function preflopEvs({ features }: ModelContext, terms: NodeTerms): number[] {
  const equity = preflopEquity(features, terms.raises);
  const aces = terms.toCall > 0 && features.preflopTags.includes('AAxx');
  const { actions, pot } = terms;
  const evs = new Array<number>(actions.length);
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i] as ActionTerms;
    if (a.kind === 'fold') {
      evs[i] = 0;
    } else if (a.kind === 'passive') {
      const ev = equity * a.realization * a.calledPot - a.chips;
      evs[i] = aces ? Math.max(ev, ACES_CALL * pot) : ev;
    } else {
      const called = Math.max(0, equity - a.called) * a.realization * a.calledPot - a.chips;
      evs[i] = a.foldEquity * pot + (1 - a.foldEquity) * called;
    }
  }
  return evs;
}

// Reused between calls so that estimating equity allocates nothing.
const estimate: EquityEstimate = { equity: 0, drawShare: 0 };

function postflopEvs({ features, hand, node }: ModelContext, terms: NodeTerms): number[] {
  const { texture, actions, pot } = terms;
  assert(texture, 'a postflop node needs a board');
  const { equity, drawShare } = postflopEquity(
    features,
    texture,
    node.street as PostflopStreet,
    estimate,
  );
  const hardness = 1 - DRAW_SOFTENS * drawShare;
  const continuing =
    terms.facingGamma === 1 ? equity : equity ** (1 + (terms.facingGamma - 1) * hardness);
  const bluff = BLUFF_BLOCKER * blockerValue(hand, texture) * Math.max(0, 1 - 2 * equity);
  const monster = clamp((equity - TRAP_RANGE[0]) / TRAP_RANGE[1], 0, 1);
  const evs = new Array<number>(actions.length);
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i] as ActionTerms;
    if (a.kind === 'fold') {
      evs[i] = 0;
    } else if (a.kind === 'passive') {
      const realization = a.realization - a.drawPrice * drawShare;
      evs[i] = continuing * realization * a.calledPot - a.chips + a.trap * monster;
    } else {
      const whenCalled = equity ** (1 + (a.called - 1) * hardness);
      const folds = a.foldEquity + bluff;
      evs[i] = folds * pot + (1 - folds) * (whenCalled * a.realization * a.calledPot - a.chips);
    }
  }
  return evs;
}

export const HeuristicModel: StrategyModel = {
  id: 'heuristic',
  decide(ctx) {
    const terms = nodeTerms(ctx.node);
    const evs = terms.texture ? postflopEvs(ctx, terms) : preflopEvs(ctx, terms);
    return { freqs: mixByEv(evs, TEMPERATURE * terms.pot, FREQ_FLOOR), evs };
  },
};
