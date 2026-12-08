/*
 * Everything about a decision node that every hand shares, worked out once per node so `decide`
 * only has to do a little arithmetic. EVs are in bb relative to folding now:
 *
 *   fold        0
 *   check/call  equity * realization * (pot + toCall) - toCall
 *   bet/raise   fe * pot + (1 - fe) * (equityWhenCalled * realization * calledPot - chips)
 *
 * where `chips` is what the actor puts in and `calledPot` the pot after the opponent calls.
 *
 * Constants:
 *  OOP_REALIZATION    share of equity realized out of position (1 in position, and whenever nobody
 *                     can bet again).
 *  LIMP_REALIZATION   completing the small blind realizes badly: capped range, invites a raise.
 *  DRAW_PRICE         realization a pure draw loses per pot-sized bet it faces.
 *  PREFLOP_FOLD       fold equity of a preflop raise, by raises already made.
 *  PREFLOP_CALLED     equity lost when a preflop raise gets called, by raises already made. These
 *                     place the raise/call boundary, and so set the raising frequencies.
 *  BASE_FOLD          postflop fold equity of a tiny bet, per street.
 *  SIZE_FOLD          extra fold equity as the size f (in pots) grows, times f / (1 + f).
 *  WET_FOLD           fold equity lost on a fully wet board.
 *  RAISE_FOLD         fold equity lost when raising a bettor, and again per further raise.
 *  DONK_FOLD          fold equity lost when betting into the player who made the last raise or bet
 *                     on an earlier street, whose range is the stronger one.
 *  CALLED_GAMMA       postflop equityWhenCalled = equity ^ (1 + CALLED_GAMMA * f): bigger bets get
 *                     called by stronger hands. RAISE_GAMMA is added when raising.
 *  FACING_GAMMA       equity against a bet of f pots = equity ^ (1 + FACING_GAMMA * f), plus
 *                     RERAISE_GAMMA per raise behind it.
 *  TRAP_VALUE         pots a monster gains by checking out of position to that player, who can then
 *                     be check-raised. Without it every strong hand leads and checking ranges are capped.
 *  MAX_SIZE           f is capped here so huge overbets stay finite in effect.
 */
import type { Player } from '@/core';
import { opponentOf, streetSteps } from '../actions';
import { isBoardStep } from '../types';
import type { Action, ActionPath, NodeState } from '../types';
import { boardTexture } from './heuristicPostflop';
import type { BoardTexture, PostflopStreet } from './heuristicPostflop';
import { clamp } from './heuristicMath';

const OOP_REALIZATION = 0.85;
const LIMP_REALIZATION = 0.7;
const DRAW_PRICE = 0.1;

const PREFLOP_FOLD: readonly number[] = [0.22, 0.14, 0.12, 0.1];
const PREFLOP_CALLED: readonly number[] = [0.045, 0.025, 0.045, 0.045];

const BASE_FOLD: Readonly<Record<PostflopStreet, number>> = { flop: 0.14, turn: 0.12, river: 0.1 };
const SIZE_FOLD = 0.6;
const WET_FOLD = 0.1;
const RAISE_FOLD = 0.08;
const DONK_FOLD = 0.12;
const TRAP_VALUE = 0.45;
const FOLD_RANGE = [0.02, 0.75] as const;
const CALLED_GAMMA = 0.9;
const RAISE_GAMMA = 0.5;
const FACING_GAMMA = 0.22;
const RERAISE_GAMMA = 0.4;
const MAX_SIZE = 2;

export type TermKind = 'fold' | 'passive' | 'aggressive';

export interface ActionTerms {
  kind: TermKind;
  /** Chips the actor adds. */
  chips: number;
  /** Pot being fought over when no one folds. */
  calledPot: number;
  realization: number;
  /** Passive only: realization a pure draw loses by paying this price. */
  drawPrice: number;
  /** Check only: bb a monster gains by trapping. */
  trap: number;
  /** Aggressive only: chance the opponent folds. */
  foldEquity: number;
  /** Aggressive only: preflop equity penalty, or postflop equity exponent, when called. */
  called: number;
}

export interface NodeTerms {
  pot: number;
  toCall: number;
  /** Preflop raises made so far. */
  raises: number;
  /** Postflop exponent applied to equity for calling the bet faced (1 when unopened). */
  facingGamma: number;
  texture: BoardTexture | null;
  actions: readonly ActionTerms[];
}

const isAggression = (id: string): boolean => /^(b\d+|r\d+|allin)$/.test(id);

/** Who made the last bet or raise of the hand, replaying the turn order along the path. */
function lastAggressor(path: ActionPath): Player | null {
  let actor: Player = 'SB';
  let last: Player | null = null;
  for (const step of path) {
    if (isBoardStep(step)) {
      actor = 'BB';
      continue;
    }
    if (isAggression(step)) last = actor;
    actor = opponentOf(actor);
  }
  return last;
}

function build(node: NodeState): NodeTerms {
  const me = node.toAct ?? 'SB';
  const opp = opponentOf(me);
  const { pot, street } = node;
  const toCall = Math.min(Math.max(0, node.committed[opp] - node.committed[me]), node.stacks[me]);
  const raises = streetSteps(node.path).filter(isAggression).length;
  const preflop = street === 'preflop';
  const texture = street === 'preflop' ? null : boardTexture(node.board);
  const inPosition = me === 'SB';
  const donking = !preflop && toCall === 0 && lastAggressor(node.path) === opp;
  const facingSize = toCall > 0 ? Math.min(toCall / Math.max(pot - toCall, 1), MAX_SIZE) : 0;
  const facingGamma =
    toCall > 0 ? 1 + FACING_GAMMA * facingSize + RERAISE_GAMMA * Math.max(0, raises - 1) : 1;

  const passive = (action: Action): ActionTerms => {
    const closesAll =
      node.stacks[opp] <= 0 || (action.kind === 'call' && toCall >= node.stacks[me]);
    // Calling a river bet ends the hand; a river check can still be bet into.
    const noMoreBetting = closesAll || (street === 'river' && action.kind === 'call');
    const limp = preflop && raises === 0 && action.kind === 'call';
    const positional = inPosition ? 1 : OOP_REALIZATION;
    return {
      kind: 'passive',
      chips: action.kind === 'call' ? toCall : 0,
      calledPot: pot + (action.kind === 'call' ? toCall : 0),
      realization: noMoreBetting ? 1 : limp ? LIMP_REALIZATION : positional,
      drawPrice: noMoreBetting ? 0 : DRAW_PRICE * facingSize,
      trap: donking && !inPosition ? TRAP_VALUE * pot : 0,
      foldEquity: 0,
      called: 0,
    };
  };

  const aggressive = (action: Action): ActionTerms => {
    const chips = action.amount - node.committed[me];
    const raiseBy = action.amount - node.committed[opp];
    const calledBy = Math.min(raiseBy, node.stacks[opp]);
    const size = Math.min(raiseBy / (pot + toCall), MAX_SIZE);
    const allIn = chips >= node.stacks[me] || calledBy >= node.stacks[opp];
    const level = Math.min(raises, PREFLOP_FOLD.length - 1);
    let foldEquity: number;
    let called: number;
    if (!texture) {
      foldEquity = PREFLOP_FOLD[level] as number;
      called = PREFLOP_CALLED[level] as number;
    } else {
      foldEquity =
        BASE_FOLD[street as PostflopStreet] +
        (SIZE_FOLD * size) / (1 + size) -
        WET_FOLD * texture.wetness -
        (toCall > 0 ? RAISE_FOLD * Math.max(1, raises) : 0) -
        (donking ? DONK_FOLD : 0);
      called = 1 + CALLED_GAMMA * size + (toCall > 0 ? RAISE_GAMMA : 0);
    }
    return {
      kind: 'aggressive',
      drawPrice: 0,
      trap: 0,
      chips,
      // An opponent who cannot cover the raise only ever contests the part they can call.
      calledPot: pot + chips - (raiseBy - calledBy) + calledBy,
      realization: allIn || inPosition || street === 'river' ? 1 : OOP_REALIZATION,
      foldEquity: clamp(foldEquity, FOLD_RANGE[0], FOLD_RANGE[1]),
      called,
    };
  };

  const actions = node.actions.map((action): ActionTerms => {
    if (action.kind === 'fold') {
      const none = { chips: 0, calledPot: 0, realization: 0, drawPrice: 0, trap: 0 };
      return { kind: 'fold', ...none, foldEquity: 0, called: 0 };
    }
    return action.kind === 'check' || action.kind === 'call' ? passive(action) : aggressive(action);
  });
  return { pot, toCall, raises, facingGamma, texture, actions };
}

const cache = new WeakMap<NodeState, NodeTerms>();

export function nodeTerms(node: NodeState): NodeTerms {
  let terms = cache.get(node);
  if (!terms) {
    terms = build(node);
    cache.set(node, terms);
  }
  return terms;
}
