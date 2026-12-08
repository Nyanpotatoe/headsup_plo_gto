import { parseCards } from '@/core';
import type { Board, Player, Street } from '@/core';
import { assert } from '@/lib';
import { legalActions, opponentOf, roundChips, streetSteps } from './actions';
import { boardStep, isBoardStep } from './types';
import type { ActionPath, NodeState, PathStep, SpotConfig } from './types';

export { legalActions };

const NEXT_STREET: Readonly<Record<Exclude<Street, 'river'>, Street>> = {
  preflop: 'flop',
  flop: 'turn',
  turn: 'river',
};

const NOBODY = { SB: 0, BB: 0 } as const;

const withActions = (spot: SpotConfig, state: NodeState): NodeState => ({
  ...state,
  actions: legalActions(spot, state),
});

/** Preflop, blinds posted, SB (the button) to act. */
export function rootNode(spot: SpotConfig): NodeState {
  return withActions(spot, {
    spotId: spot.id,
    path: [],
    street: 'preflop',
    board: [],
    pot: roundChips(spot.sb + spot.bb),
    stacks: { SB: roundChips(spot.stackBb - spot.sb), BB: roundChips(spot.stackBb - spot.bb) },
    committed: { SB: spot.sb, BB: spot.bb },
    toAct: 'SB',
    awaitingBoard: false,
    terminal: null,
    actions: [],
  });
}

/** Closes the betting on the current street: deal the next one, or show down after the river. */
function closeStreet(state: NodeState): NodeState {
  const closed = { ...state, committed: NOBODY, toAct: null, actions: [] };
  if (state.street === 'river') return { ...closed, terminal: { kind: 'showdown' } };
  return { ...closed, street: NEXT_STREET[state.street], awaitingBoard: true };
}

function deal(spot: SpotConfig, state: NodeState, step: PathStep): NodeState {
  assert(state.awaitingBoard, `cannot deal "${step}": the node is not awaiting a board`);
  const cards = parseCards(step.slice('board:'.length));
  assert(step === boardStep(cards), `malformed board step: "${step}"`);
  const needed = state.board.length === 0 ? 3 : 1;
  assert(cards.length === needed, `"${step}": the ${state.street} needs ${needed} card(s)`);
  const board: Board = [...state.board, ...cards];
  assert(new Set(board).size === board.length, `"${step}": card already on the board`);

  const dealt: NodeState = { ...state, path: [...state.path, step], board, awaitingBoard: false };
  const allIn = state.stacks.SB <= 0 || state.stacks.BB <= 0;
  // Nobody can bet once a player is all-in, so the rest of the board simply runs out.
  if (allIn) return closeStreet(dealt);
  return withActions(spot, { ...dealt, toAct: 'BB' });
}

function act(spot: SpotConfig, state: NodeState, step: PathStep): NodeState {
  const me: Player | null = state.toAct;
  assert(me, `cannot act "${step}": nobody is to act`);
  const action = state.actions.find((a) => a.id === step);
  assert(action, `illegal action "${step}"; legal: ${state.actions.map((a) => a.id).join(', ')}`);
  const path = [...state.path, step];

  if (action.kind === 'fold') {
    const terminal = { kind: 'fold', winner: opponentOf(me) } as const;
    return { ...state, path, toAct: null, actions: [], terminal };
  }

  const added = action.amount - state.committed[me];
  const next: NodeState = {
    ...state,
    path,
    pot: roundChips(state.pot + added),
    stacks: { ...state.stacks, [me]: roundChips(state.stacks[me] - added) },
    committed: { ...state.committed, [me]: action.amount },
  };
  // A check or call ends the street unless it is the first action (a limp, or the opening check).
  const passive = action.kind === 'check' || action.kind === 'call';
  if (passive && streetSteps(path).length >= 2) return closeStreet(next);
  return withActions(spot, { ...next, toAct: opponentOf(me) });
}

/** Applies an action id or a `board:` step. Throws on anything illegal. */
export function applyStep(spot: SpotConfig, state: NodeState, step: PathStep): NodeState {
  assert(state.spotId === spot.id, `node belongs to "${state.spotId}", not "${spot.id}"`);
  assert(!state.terminal, `cannot apply "${step}": the hand is over`);
  return isBoardStep(step) ? deal(spot, state, step) : act(spot, state, step);
}

export function nodeAt(spot: SpotConfig, path: ActionPath): NodeState {
  return path.reduce((state, step, i) => {
    try {
      return applyStep(spot, state, step);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`invalid path "${path.join('.')}" at step ${i + 1}: ${reason}`, {
        cause: error,
      });
    }
  }, rootNode(spot));
}
