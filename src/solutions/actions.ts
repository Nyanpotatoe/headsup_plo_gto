import type { Player } from '@/core';
import { fmtBb } from '@/lib';
import { isBoardStep } from './types';
import type { Action, ActionPath, NodeState, SpotConfig } from './types';

/** A size that would use at least this share of the stack behind is played as all-in. */
const ALLIN_THRESHOLD = 0.9;

/** Chips are tracked to the hundredth of a big blind so float noise never reaches the tree. */
export const roundChips = (x: number): number => Math.round(x * 100) / 100;

export const opponentOf = (player: Player): Player => (player === 'SB' ? 'BB' : 'SB');

/** The action ids taken since the last card was dealt. */
export function streetSteps(path: ActionPath): ActionPath {
  let start = path.length;
  while (start > 0 && !isBoardStep(path[start - 1] ?? '')) start--;
  return path.slice(start);
}

const isAggressive = (id: string): boolean => /^(b\d+|r\d+|allin)$/.test(id);

/** `2.50` reads as `2.5` and `2.00` as `2` on buttons. */
const chipLabel = (x: number): string => fmtBb(x).replace(/\.?0+$/, '');

function raiseCapReached(spot: SpotConfig, state: NodeState, facingBet: boolean): boolean {
  const aggressive = streetSteps(state.path).filter(isAggressive).length;
  if (state.street === 'preflop') return aggressive >= spot.sizing.maxPreflopRaises;
  // Postflop the opening bet is not a raise.
  return facingBet && aggressive - 1 >= spot.sizing.maxPostflopRaises;
}

function aggressiveActions(spot: SpotConfig, state: NodeState, me: Player): Action[] {
  const opp = opponentOf(me);
  const mine = state.committed[me];
  const stack = state.stacks[me];
  const toCall = Math.max(0, state.committed[opp] - mine);
  if (stack <= toCall || state.stacks[opp] <= 0) return [];
  if (raiseCapReached(spot, state, toCall > 0)) return [];

  const preflop = state.street === 'preflop';
  const isRaise = preflop || toCall > 0;
  const { sizing } = spot;
  const fracs = preflop
    ? sizing.preflopRaiseFracs
    : isRaise
      ? sizing.postflopRaiseFracs
      : sizing.postflopBetFracs;

  const actions: Action[] = [];
  for (const frac of fracs) {
    let amount = roundChips(mine + toCall + frac * (state.pot + toCall));
    if (!isRaise) amount = Math.max(amount, spot.bb);
    const allin = amount - mine >= ALLIN_THRESHOLD * stack;
    if (allin) amount = roundChips(mine + stack);
    if (actions.some((a) => a.amount === amount)) continue;
    if (allin) {
      actions.push({ id: 'allin', kind: 'allin', amount, label: `All-in ${chipLabel(amount)}` });
      continue;
    }
    const pct = Math.round(frac * 100);
    const size = pct === 100 ? 'Pot' : `${pct}%`;
    actions.push({
      id: `${isRaise ? 'r' : 'b'}${pct}`,
      kind: isRaise ? 'raise' : 'bet',
      amount,
      sizeFrac: frac,
      label: `${isRaise ? 'Raise' : 'Bet'} ${size}`,
    });
  }
  return actions;
}

/** Pot-limit actions for `state.toAct`, passive first, then by size. */
export function legalActions(spot: SpotConfig, state: NodeState): Action[] {
  const me = state.toAct;
  if (me === null) return [];
  const mine = state.committed[me];
  const toCall = Math.max(0, state.committed[opponentOf(me)] - mine);
  const passive: Action[] = [];
  if (toCall > 0) {
    const paid = Math.min(toCall, state.stacks[me]);
    passive.push(
      { id: 'f', kind: 'fold', amount: mine, label: 'Fold' },
      { id: 'c', kind: 'call', amount: roundChips(mine + paid), label: `Call ${chipLabel(paid)}` },
    );
  } else {
    passive.push({ id: 'x', kind: 'check', amount: mine, label: 'Check' });
  }
  return [...passive, ...aggressiveActions(spot, state, me)];
}
