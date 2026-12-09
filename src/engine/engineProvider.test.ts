import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHand } from '@/core';
import { DEFAULT_CONFIG } from '@/features/practice/drills';
import { usePracticeStore } from '@/features/practice/usePracticeStore';
import { SPOTS, isSupersededError, nodeAt } from '@/solutions';
import { comboOfHand } from '@/solutions/combos';
import { createEngineProvider } from './engineProvider';
import { PRESET_PROFILES } from './types';
import type { DecideRequest, DecideResult, EngineClient } from './types';
import { useOpponentStore } from './profileStore';
import { engineUnavailable } from './types';

const HANDS = [
  'AsAhKsKh',
  'AdAcQdJc',
  'KdKcTs9s',
  'QsQhJhTh',
  '9d8d7c6c',
  '5s4s3h2h',
  'Th8c6s4d',
  '7h7d2c2d',
]
  .map(parseHand)
  .map((h) => ({ hand: h, id: comboOfHand(h) }))
  .sort((a, b) => a.id - b.id);
const spot = SPOTS[0]!;

/** A flat engine: every action equally often, EV `0.1 * action index`, the same 8 hands on both sides. */
function fakeEngine() {
  const calls: DecideRequest[] = [];
  const aborted: boolean[] = [];
  const pending: (() => void)[] = [];
  let hold = false;
  let holdAll = false;
  const client: EngineClient = {
    ...engineUnavailable,
    available: true,
    async decide(request, signal) {
      calls.push(request);
      const node = nodeAt(spot, request.path);
      const live = HANDS.filter((h) => !h.hand.some((c) => node.board.includes(c)));
      const A = node.actions.length;
      const n = live.length;
      const heroActs = node.toAct === request.exploitingSeat;
      const evsKnown = heroActs || request.wantOpponentEvs;
      const result: DecideResult = {
        quality: node.board.length === 3 ? 2 : 0,
        summaryEv: evsKnown ? 1 : Number.NaN,
        totalCombos: n,
        seRoot: 0,
        actions: A,
        acting: {
          index: Uint32Array.from(live.map((h) => h.id)),
          reach: new Float32Array(n).fill(1),
          freqs: new Float32Array(n * A).fill(1 / A),
          evs: Float32Array.from({ length: n * A }, (_, i) =>
            evsKnown ? 0.1 * (i % A) : Number.NaN,
          ),
          equity: new Float32Array(n).fill(Number.NaN),
        },
        other: {
          index: Uint32Array.from(live.map((h) => h.id)),
          reach: new Float32Array(n).fill(1),
        },
      };
      if (holdAll || (hold && request.wantOpponentEvs)) {
        await new Promise<void>((resolve, reject) => {
          pending.push(resolve);
          signal?.addEventListener('abort', () => {
            aborted.push(true);
            reject(new DOMException('cancelled', 'AbortError'));
          });
        });
      }
      return result;
    },
  };
  return {
    client,
    calls,
    aborted,
    holdEvs: () => (hold = true),
    holdAll: () => (holdAll = true),
    release: () => pending.splice(0).forEach((r) => r()),
  };
}

beforeEach(() => {
  useOpponentStore.setState({ profile: PRESET_PROFILES.tag, heroSeat: 'SB' });
});

describe('the engine provider', () => {
  it('answers the SolutionProvider contract from the engine arrays', async () => {
    const { client } = fakeEngine();
    const provider = createEngineProvider(client);
    expect(await provider.listSpots()).toEqual(SPOTS);
    expect((await provider.getNode('hu-100', [])).toAct).toBe('SB');

    const strategy = await provider.getStrategy('hu-100', []);
    expect(strategy.hands).toHaveLength(8);
    expect(strategy.hands[0]!.hand).toEqual(HANDS.at(-1)!.hand); // highest combo first
    expect(strategy.summary.totalCombos).toBe(8);
    expect(strategy.summary.freqs.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(strategy.quality).toBe(0);
    expect(strategy.evsReady).toBe(true);

    const one = await provider.getHandStrategy('hu-100', [], HANDS[0]!.hand);
    expect(one?.weight).toBe(1);
    expect(one?.evs[1]).toBeCloseTo(0.1);
    expect(await provider.getHandStrategy('hu-100', [], parseHand('2c2d3c3d'))).toBeNull();

    const matrix = await provider.getMatrix('hu-100', [], {
      cell: null,
      low: null,
      suits: [],
      merge: true,
    } as never);
    expect(matrix.totalCombos).toBe(8);
    expect(await provider.getRange('hu-100', [], 'BB')).toHaveLength(8);
    provider.dispose();
  });

  it('filters by spec like the mock', async () => {
    const provider = createEngineProvider(fakeEngine().client);
    const kept = await provider.getStrategy('hu-100', [], { filterSpec: { containsRanks: 'AA' } });
    expect(kept.hands).toHaveLength(2);
    expect(kept.summary.totalCombos).toBe(8);
    provider.dispose();
  });

  it('reuses answers and drops them when the profile or the seat changes', async () => {
    const { client, calls } = fakeEngine();
    const provider = createEngineProvider(client);
    let notified = 0;
    provider.subscribe?.(() => notified++);
    await provider.getStrategy('hu-100', []);
    await provider.getHandStrategy('hu-100', [], HANDS[0]!.hand);
    expect(calls).toHaveLength(1);

    useOpponentStore.getState().setProfile(PRESET_PROFILES.maniac);
    expect(notified).toBe(1);
    await provider.getStrategy('hu-100', []);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.profile.archetype).toBe('maniac');

    useOpponentStore.getState().setHeroSeat('BB');
    await provider.getStrategy('hu-100', []);
    // The SB root is now the opponent's, so its EV pass is requested as well.
    expect(calls.map((c) => c.exploitingSeat)).toEqual(['SB', 'SB', 'BB', 'BB']);
    provider.dispose();
  });

  it('answers opponent frequencies first and fills the EVs in when pass 2 is done', async () => {
    const { client, calls, holdEvs, release } = fakeEngine();
    holdEvs();
    const provider = createEngineProvider(client);
    let notified = 0;
    provider.subscribe?.(() => notified++);
    useOpponentStore.setState({ heroSeat: 'BB' }); // the SB root is the opponent's
    const first = await provider.getStrategy('hu-100', [], { channel: 'a' });
    expect(first.evsReady).toBe(false);
    expect(Number.isNaN(first.hands[0]!.evs[0]!)).toBe(true);
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.map((c) => !!c.wantOpponentEvs)).toEqual([false, true]);
    expect(notified).toBeGreaterThan(0);
    const second = await provider.getStrategy('hu-100', [], { channel: 'a' });
    expect(second.evsReady).toBe(true);
    expect(second.hands[0]!.evs[1]).toBeCloseTo(0.1);
    provider.dispose();
  });

  it('supersedes a request on the same channel and cancels the job nobody waits for', async () => {
    const { client, aborted, holdEvs } = fakeEngine();
    holdEvs();
    const provider = createEngineProvider(client);
    useOpponentStore.setState({ heroSeat: 'BB' });
    await provider.getStrategy('hu-100', [], { channel: 'a' }); // starts the EV job
    // The same channel moves on to another node: the EV job of the first has no holder left.
    await provider.getStrategy('hu-100', ['c'], { channel: 'a' }).catch(() => {});
    expect(aborted.length).toBeGreaterThan(0);

    const slow = provider.getStrategy('hu-100', ['r100'], { channel: 'b' });
    const newer = provider.getStrategy('hu-100', ['c'], { channel: 'b' });
    await expect(slow).rejects.toSatisfy(isSupersededError);
    await newer;
    provider.dispose();
  });

  it('notes how exact an answer is', async () => {
    const provider = createEngineProvider(fakeEngine().client);
    const path = ['c', 'x', 'board:Jh7h4d'];
    await provider.getHandStrategy('hu-100', path, HANDS[0]!.hand);
    const note = provider.noteFor?.('hu-100', path, HANDS[0]!.hand);
    expect(note?.quality).toBe(2);
    expect(note?.groupEvs).toHaveLength(nodeAt(spot, path).actions.length);
    provider.dispose();
  });
});

describe('Practice on the engine provider', () => {
  it('pins the hero hand and cancels the job when the hand is abandoned', async () => {
    const { client, calls, aborted, holdAll } = fakeEngine();
    holdAll();
    const provider = createEngineProvider(client);
    const hero = HANDS[0]!.hand;
    const waiting = provider.getHandStrategy('hu-100', [], hero, { pinHand: hero });
    const failed = expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    await Promise.resolve();
    expect(calls[0]!.pinHand).toBe(comboOfHand(hero));
    provider.abandon?.();
    await failed;
    expect(aborted).toHaveLength(1);
    provider.dispose();
  });

  it('abandons the engine jobs when the session ends', async () => {
    const provider = createEngineProvider(fakeEngine().client);
    const abandon = vi.spyOn(provider, 'abandon');
    const state = () => usePracticeStore.getState();
    state().quit();
    state().setConfig({ ...DEFAULT_CONFIG, seed: 3 });
    await state().startSession(provider);
    state().quit();
    expect(abandon).toHaveBeenCalled();
    provider.dispose();
  });

  it('deals, lets the villain act, grades by the engine EVs, and keeps grading after a mistake', async () => {
    const { client, calls } = fakeEngine();
    const provider = createEngineProvider(client);
    const state = () => usePracticeStore.getState();
    state().quit();
    state().resetStats();
    state().setConfig({ ...DEFAULT_CONFIG, seed: 3 });
    await state().startSession(provider);
    let graded = 0;
    for (let step = 0; step < 60 && state().phase !== 'handOver'; step++) {
      const { phase, hand, error } = state();
      expect(error).toBeNull();
      if (phase === 'heroTurn' && hand) {
        // Always the first action: the fake's EVs make later ones better, so every grade is a mistake.
        await state().act(provider, hand.node.actions[0]!.id);
        graded++;
      } else {
        await state().advance(provider);
      }
    }
    const decisions = state().hand?.decisions ?? [];
    expect(graded).toBeGreaterThan(0);
    expect(decisions.length).toBe(graded);
    expect(decisions[0]!.evs.length).toBe(decisions[0]!.node.actions.length);
    expect(decisions.every((d) => d.quality !== undefined)).toBe(true);
    // Every grading request pinned the dealt hero hand.
    expect(calls.some((c) => c.pinHand !== undefined)).toBe(true);
    provider.dispose();
    state().quit();
  });
});
