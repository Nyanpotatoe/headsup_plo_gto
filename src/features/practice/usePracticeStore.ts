/*
 * The trainer's state machine:
 *
 *   setup -> dealing -> heroTurn -> feedback -> villainTurn/heroTurn -> ... -> handOver -> dealing
 *                   \-> villainTurn (when the villain is first to act)
 *
 * A hero action that ends the hand goes straight to handOver, whose summary carries the feedback.
 * The store has no timers: the page calls `advance` after its delays (or on a key press).
 *
 * State:
 *   config      drill settings (persisted)
 *   history     hand count and graded decisions since the last reset (persisted)
 *   phase       see above
 *   seed        session seed; hand n draws everything from createRng(`seed:n`)
 *   handNumber  1-based within the session
 *   spot        the spot being drilled, known once dealing starts
 *   hand        the hand on the table (cards, node, log, decisions); null while dealing
 *   villainAction  the villain's sampled action, shown as pending until `advance` applies it
 *   busy        a provider call is in flight; further input is ignored
 *   error       message of a failed provider call, else null
 */
import { create } from 'zustand';
import { assert, createRng } from '@/lib';
import type { HandStrategy, RequestAwareProvider, SolutionProvider, SpotConfig } from '@/solutions';
import type { DrillConfig } from './drills';
import { gradeDecision } from './grading';
import { applyAction, dealHand, isHandOver, runBoards } from './hand';
import type { Decision, HandContext, TableHand } from './hand';
import { EMPTY_HISTORY, addDecision, loadPersisted, savePersisted } from './persistence';
import type { History } from './persistence';

export type Phase = 'setup' | 'dealing' | 'heroTurn' | 'feedback' | 'villainTurn' | 'handOver';

export interface PracticeState {
  config: DrillConfig;
  history: History;
  phase: Phase;
  seed: number;
  handNumber: number;
  spot: SpotConfig | null;
  hand: TableHand | null;
  villainAction: string | null;
  busy: boolean;
  error: string | null;
  setConfig: (patch: Partial<DrillConfig>) => void;
  startSession: (provider: SolutionProvider) => Promise<void>;
  nextHand: (provider: SolutionProvider) => Promise<void>;
  act: (provider: SolutionProvider, actionId: string) => Promise<void>;
  advance: (provider: SolutionProvider) => Promise<void>;
  quit: () => void;
  resetStats: () => void;
}

const IDLE = {
  phase: 'setup',
  seed: 0,
  handNumber: 0,
  spot: null,
  hand: null,
  villainAction: null,
  busy: false,
  error: null,
} as const;

/** The engine provider takes a pinned hand and cancels abandoned jobs; the others ignore both. */
const engineAware = (provider: SolutionProvider) => provider as RequestAwareProvider;

export const usePracticeStore = create<PracticeState>()((set, get) => {
  let ctx: HandContext | null = null;
  /** Fetched while the hero is thinking, so that feedback is instant. */
  let heroStrategy: Promise<HandStrategy | null> | null = null;
  /** Bumped whenever the hand on the table is abandoned; late answers are then dropped. */
  let generation = 0;

  async function run(task: (alive: () => boolean) => Promise<void>): Promise<void> {
    const mine = generation;
    const alive = () => mine === generation;
    set({ busy: true, error: null });
    try {
      await task(alive);
    } catch (reason) {
      if (alive()) set({ error: reason instanceof Error ? reason.message : String(reason) });
    }
    if (alive()) set({ busy: false });
  }

  function finish(hand: TableHand): void {
    const { history } = get();
    set({
      hand,
      phase: 'handOver',
      villainAction: null,
      history: { ...history, hands: history.hands + 1 },
    });
  }

  /** Moves to whatever comes next: more cards, a decision, or the end of the hand. */
  async function proceed(from: TableHand, alive: () => boolean): Promise<void> {
    assert(ctx, 'no hand in progress');
    const { provider, spotId, rng } = ctx;
    const hand = await runBoards(ctx, from);
    if (!alive()) return;
    if (isHandOver(hand)) return finish(hand);
    const { node } = hand;
    if (node.toAct === hand.heroSeat) {
      heroStrategy = engineAware(provider).getHandStrategy(spotId, node.path, hand.hero, { pinHand: hand.hero });
      // `act` reports a failure; until then it must not surface as unhandled.
      heroStrategy.catch(() => {});
      set({ hand, phase: 'heroTurn', villainAction: null });
      return;
    }
    const strategy = await engineAware(provider).getHandStrategy(spotId, node.path, hand.villain, {
      pinHand: hand.hero,
    });
    if (!alive()) return;
    assert(strategy, 'the solution has no strategy for the villain here');
    const action = node.actions[rng.weightedIndex(strategy.freqs)];
    assert(action, 'the villain strategy does not match the node');
    set({ hand, phase: 'villainTurn', villainAction: action.id });
  }

  function deal(provider: SolutionProvider, handNumber: number): Promise<void> {
    generation++;
    engineAware(provider).abandon?.();
    set({ phase: 'dealing', hand: null, villainAction: null, handNumber });
    return run(async (alive) => {
      const [spot] = await provider.listSpots();
      assert(spot, 'the solution provider has no spots');
      const rng = createRng(`${get().seed}:${handNumber}`);
      ctx = { provider, spotId: spot.id, rng };
      const hand = await dealHand(ctx, get().config);
      if (!alive()) return;
      set({ spot });
      await proceed(hand, alive);
    });
  }

  return {
    ...loadPersisted(),
    ...IDLE,
    setConfig: (patch) => set({ config: { ...get().config, ...patch } }),
    startSession(provider) {
      set({ seed: get().config.seed ?? Date.now() % 1_000_000 });
      return deal(provider, 1);
    },
    async nextHand(provider) {
      const { phase, error, handNumber, busy } = get();
      if (phase === 'setup' || busy || (phase !== 'handOver' && error === null)) return;
      await deal(provider, handNumber + 1);
    },
    async act(provider, actionId) {
      const { phase, busy, hand } = get();
      if (phase !== 'heroTurn' || busy || !hand) return;
      const chosen = hand.node.actions.findIndex((a) => a.id === actionId);
      if (chosen < 0) return;
      await run(async (alive) => {
        assert(ctx && heroStrategy, 'no hand in progress');
        // A failed prefetch is retried, so one hiccup doesn't strand the hand.
        const strategy = await heroStrategy.catch(() =>
          engineAware(provider).getHandStrategy(hand.node.spotId, hand.node.path, hand.hero, {
            pinHand: hand.hero,
          }),
        );
        assert(strategy, 'the solution has no strategy for this hand');
        const { freqs, evs } = strategy;
        const score = gradeDecision(evs, chosen, hand.node.pot);
        // Engine answers say how exact they are; the mock has no note.
        const note = (provider as RequestAwareProvider).noteFor?.(
          hand.node.spotId,
          hand.node.path,
          hand.hero,
        );
        const decision: Decision = {
          ...score,
          node: hand.node,
          chosenId: actionId,
          freqs,
          evs,
          ...note,
        };
        const next = await applyAction(ctx, hand, actionId);
        if (!alive()) return;
        const played = { ...next, decisions: [...next.decisions, decision] };
        set({ history: addDecision(get().history, score) });
        if (isHandOver(played)) finish(played);
        else set({ hand: played, phase: 'feedback' });
      });
    },
    async advance(provider) {
      const { phase, busy, hand, villainAction } = get();
      if (busy || !hand || (phase !== 'feedback' && phase !== 'villainTurn')) return;
      await run(async (alive) => {
        assert(ctx && ctx.provider === provider, 'the solution provider changed mid-hand');
        const from =
          phase === 'villainTurn' ? await applyAction(ctx, hand, villainAction ?? '') : hand;
        if (alive()) await proceed(from, alive);
      });
    },
    quit() {
      generation++;
      if (ctx) engineAware(ctx.provider).abandon?.();
      set({ ...IDLE });
    },
    resetStats: () => set({ history: EMPTY_HISTORY }),
  };
});

usePracticeStore.subscribe((state, previous) => {
  if (state.config !== previous.config || state.history !== previous.history) {
    savePersisted(state);
  }
});
