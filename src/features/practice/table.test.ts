/* Seats, outcomes and sweeps of dealt hands. */
import { beforeEach, describe, expect, it } from 'vitest';
import { parseCards, parseHand } from '@/core';
import type { Board, Player } from '@/core';
import { createRng } from '@/lib';
import { describeResult } from './describe';
import { DEFAULT_CONFIG, DRILLS, dealSeat, drillFor } from './drills';
import type { DrillConfig, DrillId, SeatChoice } from './drills';
import { applyAction, dealHand, runBoards } from './hand';
import type { HandContext, TableHand } from './hand';
import { outcomeOf } from './outcome';
import { studyLink } from './studyLink';
import { createTreeProvider } from './testProvider';

const context = (seed: string): HandContext => ({
  provider: createTreeProvider(),
  spotId: 'hu-100',
  rng: createRng(seed),
});

const config = (drill: DrillId, seat: SeatChoice): DrillConfig => ({
  ...DEFAULT_CONFIG,
  drill,
  seats: { ...DEFAULT_CONFIG.seats, [drill]: seat },
});

async function play(ctx: HandContext, from: TableHand, ...steps: string[]): Promise<TableHand> {
  let hand = from;
  for (const step of steps) hand = await runBoards(ctx, await applyAction(ctx, hand, step));
  return hand;
}

describe('hero seat', () => {
  it('mirrors a drill played from the other seat', () => {
    expect(drillFor('sb-open', 'BB').id).toBe('bb-vs-open');
    expect(drillFor('bb-vs-open', 'SB').id).toBe('sb-open');
    expect(drillFor('srp-bb', 'SB').id).toBe('srp-sb');
    expect(drillFor('srp-sb', 'SB').id).toBe('srp-sb');
    expect(drillFor('full', 'BB').id).toBe('full');
  });

  it.each(DRILLS.map((d) => d.id))('can be fixed or drawn from the seed in %s', async (id) => {
    for (const seat of ['SB', 'BB'] as const) {
      expect(dealSeat(config(id, seat), createRng('x'))).toBe(seat);
    }
    const drawn = async () => {
      const seats: Player[] = [];
      for (let n = 0; n < 20; n++) {
        seats.push((await dealHand(context(`7:${n}`), config(id, 'random'))).heroSeat);
      }
      return seats;
    };
    const first = await drawn();
    expect(new Set(first)).toEqual(new Set(['SB', 'BB']));
    expect(await drawn()).toEqual(first);
  });

  it('deals the matching line for the seat', async () => {
    const lines = async (id: DrillId, seat: Player) => {
      const hand = await dealHand(context('1'), config(id, seat));
      expect(hand.heroSeat).toBe(seat);
      return hand.log.map((e) => e.kind);
    };
    expect(await lines('sb-open', 'SB')).toEqual([]);
    expect(await lines('sb-open', 'BB')).toEqual(['action']);
    expect(await lines('bb-vs-open', 'SB')).toEqual([]);
    expect(await lines('srp-sb', 'BB')).toEqual(['action', 'action', 'board']);
  });
});

describe('sweep and outcome', () => {
  const start = (ctx: HandContext) => dealHand(ctx, config('sb-open', 'SB'));

  it('sweeps the bets into the pot only when an action closes the betting', async () => {
    const ctx = context('2');
    const opened = await play(ctx, await start(ctx), 'r100');
    expect(opened.sweep).toBeNull();
    const called = await play(ctx, opened, 'c');
    expect(called.sweep).toMatchObject({ chips: { SB: 3, BB: 3 }, actor: 'BB' });
    // The flop is dealt in the same step; the sweep stays until the next action.
    expect(called.node.board).toHaveLength(3);
    expect(outcomeOf(called)).toBeNull();
    expect((await play(ctx, called, 'x')).sweep).toBeNull();
  });

  it('gives a folded pot to the other player', async () => {
    const ctx = context('3');
    const hand = await play(ctx, await start(ctx), 'r100', 'f');
    expect(hand.sweep).toMatchObject({ chips: { SB: 3, BB: 1 }, actor: null });
    expect(outcomeOf(hand)).toMatchObject({ winner: 'SB', won: { SB: 4, BB: 0 }, heroNet: 1 });
    expect(describeResult(hand)).toBe('Villain folds. Hero wins 4.00bb (your net +1.00bb).');
    const folded = await play(ctx, await start(ctx), 'f');
    expect(describeResult(folded)).toBe('You fold. Villain wins 1.50bb (your net -0.50bb).');
  });

  it('names the winner of a showdown and the chips won', async () => {
    const ctx = context('4');
    const done = await play(ctx, await start(ctx), 'c', 'x', 'x', 'x', 'x', 'x', 'x', 'x');
    expect(done.node.terminal).toEqual({ kind: 'showdown' });
    const board = parseCards('Ks7d2c9h3s') as unknown as Board;
    const rigged = (hero: string, villain: string): TableHand => ({
      ...done,
      node: { ...done.node, board },
      hero: parseHand(hero),
      villain: parseHand(villain),
    });
    const won = rigged('KhKd4c5c', 'AhQd8c6d');
    expect(outcomeOf(won)).toMatchObject({ winner: 'SB', won: { SB: 2, BB: 0 }, heroNet: 1 });
    expect(describeResult(won)).toBe(
      'Showdown: Hero wins 2.00bb with three of a kind (your net +1.00bb).',
    );
    expect(describeResult(rigged('AhQd8c6d', 'KhKd4c5c'))).toBe(
      'Showdown: Villain wins 2.00bb with three of a kind (your net -1.00bb).',
    );
    expect(describeResult(rigged('AhQd8c6d', 'AcQh8d6h'))).toBe(
      'Showdown: split pot with high card, 1.00bb each (your net 0.00bb).',
    );
  });
});

describe('studyLink', () => {
  beforeEach(() => localStorage.clear());

  it('carries the spot, the path and the hand', async () => {
    const ctx = context('5');
    const hand = await dealHand(ctx, config('srp-bb', 'BB'));
    const link = studyLink(hand.node, hand.hero);
    expect(link).toBe(
      `/study?spot=hu-100&path=${hand.node.path.join('.')}&hand=${hand.hero.join('')}`,
    );
    const root = await ctx.provider.getNode('hu-100', []);
    expect(studyLink(root, hand.hero)).not.toContain('path=');
  });
});
