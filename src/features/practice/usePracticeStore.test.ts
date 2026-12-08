import { beforeEach, describe, expect, it } from 'vitest';
import { createRng } from '@/lib';
import { createFixtureProvider } from '@/solutions';
import type { SolutionProvider } from '@/solutions';
import { DEFAULT_CONFIG, DRILLS } from './drills';
import type { DrillConfig } from './drills';
import { EMPTY_HISTORY, loadPersisted } from './persistence';
import { createTreeProvider } from './testProvider';
import { usePracticeStore } from './usePracticeStore';

const state = () => usePracticeStore.getState();

async function start(provider: SolutionProvider, config: Partial<DrillConfig> = {}) {
  state().setConfig({ ...DEFAULT_CONFIG, seed: 11, ...config });
  await state().startSession(provider);
}

/** Plays on, choosing hero actions with `pick`, until the hand is over. */
async function finishHand(provider: SolutionProvider, pick: (count: number) => number) {
  for (let step = 0; step < 100; step++) {
    const { phase, hand, error } = state();
    expect(error).toBeNull();
    if (phase === 'handOver') return;
    if (phase === 'heroTurn' && hand) {
      const action = hand.node.actions[pick(hand.node.actions.length)];
      await state().act(provider, action?.id ?? '');
    } else {
      await state().advance(provider);
    }
  }
  throw new Error('the hand never ended');
}

beforeEach(() => {
  state().quit();
  state().resetStats();
  localStorage.clear();
});

describe('a fixture hand', () => {
  it('goes hero turn, feedback, villain turn, hand over', async () => {
    const provider = createFixtureProvider();
    const starting = start(provider, { playTo: 'street' });
    expect(state().phase).toBe('dealing');
    await starting;
    expect(state()).toMatchObject({ phase: 'heroTurn', handNumber: 1, seed: 11, busy: false });
    expect(state().hand?.heroSeat).toBe('SB');

    await state().act(provider, 'r100');
    expect(state().phase).toBe('feedback');
    expect(state().hand?.decisions).toHaveLength(1);
    expect(state().hand?.decisions[0]).toMatchObject({ chosenId: 'r100' });
    expect(state().hand?.node.path).toEqual(['r100']);
    expect(state().history.decisions).toHaveLength(1);
    expect(state().history.hands).toBe(0);

    await state().advance(provider);
    expect(state().phase).toBe('villainTurn');
    expect(['f', 'c']).toContain(state().villainAction);
    // Input meant for the hero is ignored meanwhile.
    await state().act(provider, 'f');
    expect(state().hand?.decisions).toHaveLength(1);

    await state().advance(provider);
    expect(state().phase).toBe('handOver');
    expect(state().history.hands).toBe(1);
    expect(state().hand?.log.map((e) => e.kind)).toEqual(['action', 'action']);
    expect(loadPersisted().history).toEqual(state().history);

    await state().nextHand(provider);
    expect(state()).toMatchObject({ phase: 'heroTurn', handNumber: 2 });
  });

  it('ends at once when the hero folds', async () => {
    const provider = createFixtureProvider();
    await start(provider, { drill: 'bb-vs-open' });
    expect(state().hand?.log).toHaveLength(1);
    await state().act(provider, 'f');
    expect(state().phase).toBe('handOver');
    expect(state().hand?.node.terminal).toEqual({ kind: 'fold', winner: 'SB' });
  });

  it('ignores a second click while the first is being graded', async () => {
    const provider = createFixtureProvider();
    await start(provider);
    await Promise.all([state().act(provider, 'r100'), state().act(provider, 'f')]);
    expect(state().history.decisions).toHaveLength(1);
  });

  it('reports a provider failure and can deal another hand', async () => {
    const provider = createFixtureProvider();
    await start(provider);
    // The fixture has no data for a limped pot.
    await state().act(provider, 'c');
    expect(state().error).toContain('path not in fixture');
    expect(state().busy).toBe(false);
    await state().nextHand(provider);
    expect(state()).toMatchObject({ phase: 'heroTurn', error: null, handNumber: 2 });
  });

  it('drops a hand abandoned while dealing', async () => {
    const provider = createFixtureProvider();
    const starting = start(provider);
    state().quit();
    await starting;
    expect(state()).toMatchObject({ phase: 'setup', hand: null, busy: false });
  });
});

describe('over the full bet tree', () => {
  it('deals the flop for the single-raised pot drills', async () => {
    const provider = createTreeProvider({
      freqs: (node) => node.actions.map((_, i) => (i === 0 ? 1 : 0)),
    });
    await start(provider, { drill: 'srp-bb' });
    expect(state()).toMatchObject({ phase: 'heroTurn' });
    expect(state().hand?.node.board).toHaveLength(3);
    expect(state().hand?.log.map((e) => e.kind)).toEqual(['action', 'action', 'board']);

    await start(provider, { drill: 'srp-sb' });
    expect(state()).toMatchObject({ phase: 'villainTurn', villainAction: 'x' });
    await state().advance(provider);
    expect(state().phase).toBe('heroTurn');
  });

  it('plays a full hand to showdown, dealing turn and river', async () => {
    // Index of the check or call at every node.
    const passive = createTreeProvider({
      freqs: (node) => node.actions.map((a) => (a.kind === 'check' || a.kind === 'call' ? 1 : 0)),
    });
    await start(passive, { drill: 'full', seats: { ...DEFAULT_CONFIG.seats, full: 'BB' } });
    for (let i = 0; i < 40 && state().phase !== 'handOver'; i++) {
      const hand = state().hand;
      if (state().phase === 'heroTurn' && hand) {
        const action = hand.node.actions.find((a) => a.kind === 'check' || a.kind === 'call');
        await state().act(passive, action?.id ?? '');
      } else await state().advance(passive);
    }
    const hand = state().hand;
    expect(hand?.node.terminal).toEqual({ kind: 'showdown' });
    expect(hand?.decisions).toHaveLength(4);
    const cards = [...(hand?.hero ?? []), ...(hand?.villain ?? []), ...(hand?.node.board ?? [])];
    expect(new Set(cards).size).toBe(13);
  });

  it('replays the same deals from the same seed', async () => {
    const provider = createTreeProvider();
    const deal = async () => {
      await start(provider, { drill: 'srp-bb' });
      const { hero, villain, node } = state().hand ?? {};
      return { hero, villain, board: node?.board };
    };
    expect(await deal()).toEqual(await deal());
  });

  it.each(DRILLS.flatMap((d) => [[d.id, 'street'] as const, [d.id, 'hand'] as const]))(
    'plays 20 consecutive hands of %s to end of %s',
    async (drill, playTo) => {
      const provider = createTreeProvider();
      const rng = createRng(`${drill}${playTo}`);
      state().resetStats();
      await start(provider, {
        drill,
        playTo,
        seats: { ...DEFAULT_CONFIG.seats, [drill]: 'random' },
      });
      for (let n = 1; n <= 20; n++) {
        await finishHand(provider, (count) => rng.int(count));
        const { hand } = state();
        if (playTo === 'street' && drill !== 'full' && !hand?.node.terminal) {
          expect(hand?.node.board.length).toBe(drill.startsWith('srp') ? 3 : 0);
        }
        if (n < 20) await state().nextHand(provider);
      }
      expect(state().history.hands).toBe(20);
    },
  );

  it('clears the stats on reset', async () => {
    const provider = createTreeProvider();
    await start(provider);
    await finishHand(provider, () => 0);
    state().resetStats();
    expect(state().history).toBe(EMPTY_HISTORY);
    expect(loadPersisted().history).toEqual(EMPTY_HISTORY);
  });
});
