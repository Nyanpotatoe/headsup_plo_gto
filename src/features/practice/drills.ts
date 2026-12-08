import type { Player } from '@/core';
import { assert } from '@/lib';
import type { Rng } from '@/lib';
import type { ActionPath, NodeState, SolutionProvider } from '@/solutions';

export type DrillId = 'sb-open' | 'bb-vs-open' | 'srp-bb' | 'srp-sb' | 'full';
export type PlayTo = 'street' | 'hand';
export type SeatChoice = Player | 'random';
export type AnimationSpeed = 'normal' | 'fast' | 'off';

export interface Drill {
  id: DrillId;
  name: string;
  description: string;
  /** The seat the drill is named for; null for the full hand. */
  seat: Player | null;
  /** The same situation from the other seat, played when the hero takes that seat. */
  mirror: DrillId | null;
  /** Preflop action before the first decision: none, an open, or an open and a call. */
  line: 'root' | 'open' | 'srp';
}

export const DRILLS: readonly Drill[] = [
  {
    id: 'sb-open',
    name: 'Preflop: SB open',
    description: 'First in on the button.',
    seat: 'SB',
    mirror: 'bb-vs-open',
    line: 'root',
  },
  {
    id: 'bb-vs-open',
    name: 'Preflop: BB vs open',
    description: 'Defend the big blind against a button open.',
    seat: 'BB',
    mirror: 'sb-open',
    line: 'open',
  },
  {
    id: 'srp-bb',
    name: 'SRP flop as BB',
    description: 'Single-raised pot, out of position, random flop.',
    seat: 'BB',
    mirror: 'srp-sb',
    line: 'srp',
  },
  {
    id: 'srp-sb',
    name: 'SRP flop as SB',
    description: 'Single-raised pot, in position, random flop.',
    seat: 'SB',
    mirror: 'srp-bb',
    line: 'srp',
  },
  {
    id: 'full',
    name: 'Full hand',
    description: 'From the blinds to the end of the hand.',
    seat: null,
    mirror: null,
    line: 'root',
  },
];

export function getDrill(id: DrillId): Drill {
  const drill = DRILLS.find((d) => d.id === id);
  assert(drill, `unknown drill: "${id}"`);
  return drill;
}

/** The drill actually played when the hero of drill `id` sits in `seat`. */
export function drillFor(id: DrillId, seat: Player): Drill {
  const drill = getDrill(id);
  return drill.mirror && drill.seat !== seat ? getDrill(drill.mirror) : drill;
}

export interface DrillConfig {
  drill: DrillId;
  /** Remembered per drill, so that each starts out in the seat it is named for. */
  seats: Readonly<Record<DrillId, SeatChoice>>;
  playTo: PlayTo;
  /** Pause on the feedback before play resumes; 0 waits for the player. */
  autoAdvanceMs: number;
  showStrategy: boolean;
  animation: AnimationSpeed;
  /** Fixes the session seed; null draws a new one for every session. */
  seed: number | null;
}

export const DEFAULT_CONFIG: DrillConfig = {
  drill: 'sb-open',
  seats: { 'sb-open': 'SB', 'bb-vs-open': 'BB', 'srp-bb': 'BB', 'srp-sb': 'SB', full: 'random' },
  playTo: 'hand',
  autoAdvanceMs: 1000,
  showStrategy: true,
  animation: 'normal',
  seed: null,
};

export const seatChoice = (config: DrillConfig): SeatChoice => config.seats[config.drill];

/** The hero's seat for the next hand; a random one is drawn from the hand's RNG. */
export function dealSeat(config: DrillConfig, rng: Rng): Player {
  const choice = seatChoice(config);
  return choice === 'random' ? rng.pick<Player>(['SB', 'BB']) : choice;
}

/** A full hand is by definition played out. */
export const effectivePlayTo = (config: DrillConfig): PlayTo =>
  config.drill === 'full' ? 'hand' : config.playTo;

/** The smallest raise: action ids are read from the tree rather than assumed. */
function openOf(root: NodeState): string {
  const raises = root.actions.filter((a) => a.kind === 'raise' || a.kind === 'allin');
  const open = [...raises].sort((a, b) => a.amount - b.amount)[0];
  assert(open, 'this spot has no opening raise');
  return open.id;
}

/** The preflop path every hand of the drill starts from. */
export async function startPath(
  provider: SolutionProvider,
  spotId: string,
  line: Drill['line'],
): Promise<ActionPath> {
  if (line === 'root') return [];
  const open = openOf(await provider.getNode(spotId, []));
  if (line === 'open') return [open];
  const facing = await provider.getNode(spotId, [open]);
  const call = facing.actions.find((a) => a.kind === 'call');
  assert(call, 'this spot cannot call the open');
  return [open, call.id];
}
