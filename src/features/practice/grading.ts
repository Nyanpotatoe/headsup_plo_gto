import { assert } from '@/lib';
import type { Grade } from '@/ui';

export const GRADES: readonly Grade[] = ['perfect', 'good', 'inaccuracy', 'mistake', 'blunder'];

/** Losses below this print as 0.00 bb, so they count as nothing lost. */
export const PERFECT_EV_LOSS = 0.005;

/** Upper bounds (exclusive) on EV loss as a share of the pot. Anything above the last is a blunder. */
const LIMITS: readonly (readonly [number, Grade])[] = [
  [0.01, 'good'],
  [0.05, 'inaccuracy'],
  [0.15, 'mistake'],
];

export interface Score {
  /** bb given up against the best-EV action, never negative. */
  evLoss: number;
  /** `evLoss` as a share of the pot at the decision. */
  evLossPct: number;
  grade: Grade;
}

/** Drops float noise, so that a loss of exactly 1% of the pot lands on the boundary. */
const clean = (x: number): number => Math.round(x * 1e9) / 1e9;

/** By EV loss alone: how often the solution takes an action has no say. */
export function gradeFor(evLoss: number, evLossPct: number): Grade {
  if (evLoss < PERFECT_EV_LOSS) return 'perfect';
  return LIMITS.find(([limit]) => evLossPct < limit)?.[1] ?? 'blunder';
}

export function gradeDecision(evs: readonly number[], chosen: number, pot: number): Score {
  const ev = evs[chosen];
  assert(ev !== undefined, `no strategy for action ${chosen}`);
  assert(pot > 0, `cannot grade against a pot of ${pot}`);
  const evLoss = Math.max(0, clean(Math.max(...evs) - ev));
  const evLossPct = clean(evLoss / pot);
  return { evLoss, evLossPct, grade: gradeFor(evLoss, evLossPct) };
}
