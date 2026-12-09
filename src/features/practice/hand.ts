/* One practice hand: dealing it and walking it through the tree. No React, no store. */
import type { Card, Hand, Player, Street } from '@/core';
import { useOpponentStore } from '@/engine/profileStore';
import { assert } from '@/lib';
import type { Rng } from '@/lib';
import { boardStep } from '@/solutions';
import type { NodeState, SolutionProvider } from '@/solutions';
import { actionColor } from '@/ui';
import { dealHands, drawCards, loadSampler } from './deal';
import { dealSeat, drillFor, effectivePlayTo, startPath } from './drills';
import type { DrillConfig, PlayTo } from './drills';
import type { Score } from './grading';

export type LogEntry =
  | { kind: 'action'; player: Player; label: string; color: string }
  | { kind: 'board'; street: Street; cards: readonly Card[] };

export interface Decision extends Score {
  /** The node the hero acted at: its path, pot, street and actions. */
  node: NodeState;
  chosenId: string;
  freqs: readonly number[];
  evs: readonly number[];
  /** Engine results only (see `NodeStrategy.quality`): 0 or absent means exact. */
  quality?: 0 | 1 | 2;
  seRoot?: number;
  /** EV of the hand's class per action; stands in for `evs` when the result is approximate. */
  groupEvs?: readonly number[];
}

/** The bets that went into the pot when an action closed the betting; the table animates them. */
export interface Sweep {
  /** Distinct for every sweep of a hand. */
  id: number;
  chips: Readonly<Record<Player, number>>;
  /** Whose chips were only now put out; null if the closing action added none. */
  actor: Player | null;
}

export interface TableHand {
  heroSeat: Player;
  hero: Hand;
  villain: Hand;
  startStreet: Street;
  /** Each player's chips before the blinds. */
  startStack: number;
  playTo: PlayTo;
  node: NodeState;
  log: readonly LogEntry[];
  decisions: readonly Decision[];
  /** Set from the closing action until the next one. */
  sweep: Sweep | null;
}

export interface HandContext {
  provider: SolutionProvider;
  spotId: string;
  rng: Rng;
}

function actionEntry(node: NodeState, actionId: string): LogEntry {
  const action = node.actions.find((a) => a.id === actionId);
  assert(action && node.toAct, `illegal action "${actionId}"`);
  return {
    kind: 'action',
    player: node.toAct,
    label: action.label,
    color: actionColor(action, node.actions),
  };
}

function sweepOf(from: NodeState, to: NodeState, actionId: string, id: number): Sweep | null {
  if (!to.awaitingBoard && !to.terminal) return null;
  const action = from.actions.find((a) => a.id === actionId);
  const actor = from.toAct;
  assert(action && actor, `illegal action "${actionId}"`);
  const paid = action.kind !== 'fold' && action.kind !== 'check';
  const chips = paid ? { ...from.committed, [actor]: action.amount } : from.committed;
  return { id, chips, actor: paid ? actor : null };
}

export async function applyAction(
  ctx: HandContext,
  hand: TableHand,
  actionId: string,
): Promise<TableHand> {
  const entry = actionEntry(hand.node, actionId);
  const node = await ctx.provider.getNode(ctx.spotId, [...hand.node.path, actionId]);
  const sweep = sweepOf(hand.node, node, actionId, hand.log.length);
  return { ...hand, node, sweep, log: [...hand.log, entry] };
}

/** Deals the next street's cards, never repeating one in either hand or on the board. */
async function dealBoard(ctx: HandContext, hand: TableHand): Promise<TableHand> {
  const { node } = hand;
  const dead = [...hand.hero, ...hand.villain, ...node.board];
  const cards = drawCards(node.board.length === 0 ? 3 : 1, dead, ctx.rng);
  const next = await ctx.provider.getNode(ctx.spotId, [...node.path, boardStep(cards)]);
  const entry: LogEntry = { kind: 'board', street: next.street, cards };
  return { ...hand, node: next, log: [...hand.log, entry] };
}

/** The hand ends at a terminal node, or where the street the drill started on closes. */
export function isHandOver(hand: TableHand): boolean {
  const { node, playTo, startStreet } = hand;
  if (node.terminal) return true;
  return playTo === 'street' && (node.awaitingBoard || node.street !== startStreet);
}

/** Deals until someone has a decision or the hand is over (all-in boards run out). */
export async function runBoards(ctx: HandContext, hand: TableHand): Promise<TableHand> {
  let current = hand;
  while (!isHandOver(current) && current.node.awaitingBoard) {
    current = await dealBoard(ctx, current);
  }
  return current;
}

export async function dealHand(ctx: HandContext, config: DrillConfig): Promise<TableHand> {
  const { provider, spotId, rng } = ctx;
  const heroSeat = dealSeat(config, rng);
  // The engine's ranges depend on who exploits, so the seat is set before they are fetched.
  useOpponentStore.getState().setHeroSeat(heroSeat);
  const drill = drillFor(config.drill, heroSeat);
  const path = await startPath(provider, spotId, drill.line);
  const [mine, theirs] = await Promise.all(
    [heroSeat, heroSeat === 'SB' ? ('BB' as const) : ('SB' as const)].map((player) =>
      loadSampler(provider, spotId, path, player),
    ),
  );
  assert(mine && theirs, 'both ranges are needed to deal');
  const cards = dealHands(mine, theirs, rng);

  const log: LogEntry[] = [];
  for (const [i, step] of path.entries()) {
    log.push(actionEntry(await provider.getNode(spotId, path.slice(0, i)), step));
  }
  const root = await provider.getNode(spotId, []);
  const hand: TableHand = {
    heroSeat,
    ...cards,
    startStreet: drill.line === 'srp' ? 'flop' : 'preflop',
    startStack: root.stacks.SB + root.committed.SB,
    playTo: effectivePlayTo(config),
    node: await provider.getNode(spotId, path),
    log,
    decisions: [],
    sweep: null,
  };
  // The flop drills start with the flop itself, which is dealt whatever the play-to limit.
  return drill.line === 'srp' ? dealBoard(ctx, hand) : hand;
}
