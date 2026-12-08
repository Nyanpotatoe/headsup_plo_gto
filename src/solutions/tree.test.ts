import { describe, expect, it } from 'vitest';
import { getSpot, SPOTS } from './spots';
import { applyStep, legalActions, nodeAt, rootNode } from './tree';
import type { ActionPath, NodeState, SpotConfig } from './types';

const spot = getSpot('hu-100');
const at = (...path: string[]) => nodeAt(spot, path);
const ids = (node: NodeState) => node.actions.map((a) => a.id);
const action = (node: NodeState, id: string) => node.actions.find((a) => a.id === id);

const FLOP = 'board:Ks7d2c';
const SRP = ['r100', 'c', FLOP];
const TO_RIVER = [...SRP, 'x', 'x', 'board:3h', 'x', 'x', 'board:9s'];

describe('spots', () => {
  it('exposes hu-100 and rejects unknown ids', () => {
    expect(SPOTS.map((s) => s.id)).toEqual(['hu-100']);
    expect(spot).toMatchObject({ stackBb: 100, sb: 0.5, bb: 1 });
    expect(() => getSpot('nope')).toThrow('unknown spot');
  });
});

describe('preflop', () => {
  it('starts with blinds posted and the SB to act', () => {
    const root = rootNode(spot);
    expect(root).toMatchObject({
      street: 'preflop',
      pot: 1.5,
      toAct: 'SB',
      stacks: { SB: 99.5, BB: 99 },
      committed: { SB: 0.5, BB: 1 },
    });
    expect(root.actions.map((a) => a.label)).toEqual(['Fold', 'Call 0.5', 'Raise Pot']);
    expect(legalActions(spot, root)).toEqual(root.actions);
  });

  it('sizes pot raises: open 3, 3bet 9, 4bet 27, 5bet 81', () => {
    expect(action(at(), 'r100')?.amount).toBe(3);
    expect(action(at('r100'), 'r100')?.amount).toBe(9);
    expect(action(at('r100', 'r100'), 'r100')?.amount).toBe(27);
    expect(action(at('r100', 'r100', 'r100'), 'r100')?.amount).toBe(81);
    expect(at('r100')).toMatchObject({ pot: 4, toAct: 'BB', committed: { SB: 3, BB: 1 } });
    expect(action(at('r100'), 'c')?.label).toBe('Call 2');
  });

  it('stops raising at the cap', () => {
    expect(ids(at('r100', 'r100', 'r100', 'r100'))).toEqual(['f', 'c']);
  });

  it('plays the limp / check line to the flop', () => {
    const limped = at('c');
    expect(limped).toMatchObject({ toAct: 'BB', pot: 2 });
    expect(ids(limped)).toEqual(['x', 'r100']);
    expect(action(limped, 'r100')?.amount).toBe(3);
    expect(at('c', 'x')).toMatchObject({
      street: 'flop',
      awaitingBoard: true,
      toAct: null,
      board: [],
      actions: [],
      pot: 2,
      committed: { SB: 0, BB: 0 },
    });
  });

  it('ends the hand on a fold', () => {
    expect(at('f')).toMatchObject({ terminal: { kind: 'fold', winner: 'BB' }, actions: [] });
    expect(at('r100', 'f').terminal).toEqual({ kind: 'fold', winner: 'SB' });
  });
});

describe('postflop', () => {
  it('lets the BB act first with bet sizes on a 6bb pot', () => {
    const flop = at(...SRP);
    expect(flop).toMatchObject({ street: 'flop', toAct: 'BB', pot: 6, board: ['Ks', '7d', '2c'] });
    expect(flop.actions.map((a) => [a.id, a.amount])).toEqual([
      ['x', 0],
      ['b33', 1.98],
      ['b66', 3.96],
      ['b100', 6],
    ]);
    expect(flop.actions.map((a) => a.label)).toEqual(['Check', 'Bet 33%', 'Bet 66%', 'Bet Pot']);
    expect(legalActions(spot, flop)).toEqual(flop.actions);
  });

  it('raises the pot over a bet and caps raises per street', () => {
    const facing = at(...SRP, 'b100');
    expect(facing.toAct).toBe('SB');
    expect(action(facing, 'r100')).toMatchObject({ amount: 24, label: 'Raise Pot' });
    // 100bb pot bets run out of stack before the cap, so check it with small bets.
    expect(ids(at(...SRP, 'b33', 'r100'))).toContain('r100');
    expect(ids(at(...SRP, 'b33', 'r100', 'r100'))).toEqual(['f', 'c', 'allin']);
    const deep: SpotConfig = { ...spot, stackBb: 10_000 };
    const capped = nodeAt(deep, [...SRP, 'b33', 'r100', 'r100', 'r100']);
    expect(ids(capped)).toEqual(['f', 'c']);
  });

  it('never bets below one big blind and merges identical sizes', () => {
    const limped = at('c', 'x', FLOP);
    expect(limped.actions.map((a) => a.amount)).toEqual([0, 1, 1.32, 2]);
    const tiny: SpotConfig = {
      ...spot,
      sizing: { ...spot.sizing, postflopBetFracs: [0.1, 0.2] },
    };
    expect(ids(nodeAt(tiny, ['c', 'x', FLOP]))).toEqual(['x', 'b10']);
  });

  it('walks every street to showdown', () => {
    expect(at(...SRP, 'x').toAct).toBe('SB');
    expect(at(...SRP, 'x', 'x')).toMatchObject({ street: 'turn', awaitingBoard: true });
    expect(at(...SRP, 'b66', 'c')).toMatchObject({ street: 'turn', pot: 13.92 });
    expect(at(...TO_RIVER)).toMatchObject({ street: 'river', toAct: 'BB' });
    expect(at(...TO_RIVER, 'x', 'x')).toMatchObject({
      street: 'river',
      terminal: { kind: 'showdown' },
      toAct: null,
      awaitingBoard: false,
      actions: [],
    });
  });
});

describe('all-in', () => {
  // Pot-sized bets from a 3-bet pot get the stacks in by the turn.
  const jam: ActionPath = ['r100', 'r100', 'c', FLOP, 'b100', 'c', 'board:3h'];

  it('collapses oversized bets into one all-in action', () => {
    const turn = at(...jam);
    expect(turn.stacks).toEqual({ SB: 73, BB: 73 });
    const short: SpotConfig = { ...spot, stackBb: 28 };
    const flop = nodeAt(short, ['r100', 'r100', 'c', FLOP]);
    expect(ids(flop)).toEqual(['x', 'b33', 'b66', 'allin']);
    const shorter: SpotConfig = { ...spot, stackBb: 20 };
    const jammy = nodeAt(shorter, ['r100', 'r100', 'c', FLOP]);
    expect(ids(jammy)).toEqual(['x', 'b33', 'allin']);
    expect(action(jammy, 'allin')).toMatchObject({ amount: 11, label: 'All-in 11' });
  });

  it('runs out the remaining streets after an all-in call', () => {
    const short: SpotConfig = { ...spot, stackBb: 9.5 };
    const open = nodeAt(short, ['r100']);
    expect(ids(open)).toEqual(['f', 'c', 'allin']);
    const shoved = nodeAt(short, ['r100', 'allin']);
    expect(ids(shoved)).toEqual(['f', 'c']);
    const called: ActionPath = ['r100', 'allin', 'c'];
    const steps = [...called, FLOP, 'board:3h', 'board:9s'];
    for (const [i, street] of (['flop', 'turn', 'river'] as const).entries()) {
      expect(nodeAt(short, steps.slice(0, called.length + i))).toMatchObject({
        street,
        awaitingBoard: true,
        toAct: null,
        actions: [],
        pot: 19,
      });
    }
    expect(nodeAt(short, steps).terminal).toEqual({ kind: 'showdown' });
  });
});

describe('invalid input', () => {
  it.each([
    [['x'], 'illegal action "x"'],
    [['f', 'c'], 'the hand is over'],
    [[FLOP], 'not awaiting a board'],
    [['r100', 'c', 'x'], 'nobody is to act'],
    [['r100', 'c', 'board:Ks7d'], 'needs 3 card(s)'],
    [['r100', 'c', 'board:Ks Ks 2c'], 'malformed board step'],
    [['r100', 'c', 'board:KsKs2c'], 'already on the board'],
    [['r100', 'c', 'board:Xx7d2c'], 'invalid card'],
    [[...SRP, 'x', 'x', 'board:Ks'], 'already on the board'],
  ])('rejects %j', (path, message) => {
    expect(() => nodeAt(spot, path)).toThrow(message);
    expect(() => nodeAt(spot, path)).toThrow('invalid path');
  });

  it('rejects a node from another spot', () => {
    expect(() => applyStep({ ...spot, id: 'other' }, rootNode(spot), 'c')).toThrow('belongs to');
  });
});

describe('every line', () => {
  it('conserves chips and always terminates', () => {
    let leaves = 0;
    const boards = ['board:Ks7d2c', 'board:3h', 'board:9s'];
    const walk = (node: NodeState) => {
      expect(node.stacks.SB + node.stacks.BB + node.pot).toBeCloseTo(200, 6);
      if (node.terminal) {
        leaves++;
      } else if (node.awaitingBoard) {
        const step = boards[node.board.length === 0 ? 0 : node.board.length - 2] ?? '';
        // Only the flop is explored in depth; later streets would multiply the tree needlessly.
        if (node.street === 'flop') walk(applyStep(spot, node, step));
        else leaves++;
      } else {
        expect(node.actions.length).toBeGreaterThan(0);
        for (const a of node.actions) walk(applyStep(spot, node, a.id));
      }
    };
    walk(rootNode(spot));
    expect(leaves).toBeGreaterThan(100);
  });
});
