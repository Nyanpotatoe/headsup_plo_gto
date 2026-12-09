/*
 * A `SolutionProvider` over the layer D engine (SPEC_D 5). Hero is the exploiting seat and plays the
 * best response; the opponent plays the profile. Both come from `useOpponentStore`; changing either
 * drops every cached answer and cancels the jobs.
 *
 * Costs differ a lot by node: opponent frequencies answer at once, a hero node needs the street's
 * best-response pass (a turn takes about a minute), and an opponent node's EVs need a second pass.
 * So a hero node (or any node of Practice) is answered when its pass is done, opponent frequencies
 * come first, and their EVs follow: `subscribe` tells the hooks to ask again when they arrive.
 */
import { formatCards } from '@/core';
import type { Hand, MatrixSelection, Player } from '@/core';
import { eachInSlices, filterInSlices } from '@/solutions/chunked';
import { comboOfHand, handOfCombo } from '@/solutions/combos';
import { matchesFilter } from '@/solutions/filter';
import { buildClassMap } from '@/solutions/isomorphism';
import type { ClassMap } from '@/solutions/isomorphism';
import { Lru } from '@/solutions/lru';
import { matrixStats } from '@/solutions/matrixStats';
import type {
  FilteredStrategyQuery,
  RequestAwareProvider,
  RequestOptions,
} from '@/solutions/requests';
import { SPOTS, getSpot } from '@/solutions/spots';
import { nodeAt } from '@/solutions/tree';
import { isBoardStep } from '@/solutions/types';
import type {
  ActionPath,
  HandStrategy,
  MatrixStats,
  NodeState,
  NodeStrategy,
} from '@/solutions/types';
import { SupersededError } from '@/solutions/workerClient';
import { useOpponentStore } from './profileStore';
import { progressKey, setSolveProgress } from './solveProgress';
import type { DecideResult, EngineClient, Seat } from './types';

/** Decoded answers kept, bounded by the hands they hold (a preflop node has 270k). */
const CACHED_NODES = 24;
const CACHED_HANDS = 2_500_000;

const isAbort = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError';

interface Entry {
  node: NodeState;
  result: DecideResult;
  /** False for an opponent node whose per-hand EVs are still being computed. */
  evsReady: boolean;
  /** The street's pass has run (an opponent node answered at once has not). */
  solved: boolean;
  hands?: Promise<HandStrategy[]>;
  matrixSource?: { freqs: Float64Array; evs: Float64Array };
}

type Mode = 'node' | 'evs' | 'street';

interface Job {
  controller: AbortController;
  promise: Promise<Entry>;
  /** Channels waiting for it; `*` is the anonymous holder that never lets go. */
  holders: Set<string>;
}

export interface EngineProvider extends RequestAwareProvider {
  /** Call when the provider is dropped: stops listening to the store and cancels the jobs. */
  dispose(): void;
}

export function createEngineProvider(client: EngineClient): EngineProvider {
  const cache = new Lru<Entry>(CACHED_NODES, CACHED_HANDS);
  const classMaps = new Lru<ClassMap>(6);
  const jobs = new Map<string, Job>();
  const latest = new Map<string, number>();
  const listeners = new Set<() => void>();
  let epoch = 0;
  let serial = 0;

  const notify = () => listeners.forEach((l) => l());

  /** A pinned answer differs from the plain one in its reach column, so it is kept apart. */
  const cacheKey = (shown: string, pin?: number) => (pin === undefined ? shown : `${shown}#${pin}`);

  function reset(): void {
    epoch++;
    cache.clear();
    for (const job of jobs.values()) job.controller.abort();
    jobs.clear();
    notify();
  }
  let { profile, heroSeat } = useOpponentStore.getState();
  const unsubscribe = useOpponentStore.subscribe((s) => {
    if (s.profile === profile && s.heroSeat === heroSeat) return;
    ({ profile, heroSeat } = s);
    reset();
  });

  const stale = (e: number) => e !== epoch;

  // ---- jobs --------------------------------------------------------------------------------

  /** `channel` holds the job until it asks for something else (`retain`) or is cancelled. */
  function start(
    spotId: string,
    path: ActionPath,
    mode: Mode,
    holder: string,
    pin?: number,
  ): Promise<Entry> {
    const shown = progressKey(spotId, path);
    const nodeKey = cacheKey(shown, pin);
    const jobKey = `${mode}|${nodeKey}`;
    const existing = jobs.get(jobKey);
    if (existing) {
      existing.holders.add(holder);
      return existing.promise;
    }
    const controller = new AbortController();
    const myEpoch = epoch;
    const seat: Seat = heroSeat;
    const node = nodeAt(getSpot(spotId), path);
    const promise = client
      .decide(
        {
          spotId,
          path,
          exploitingSeat: seat,
          profile,
          wantOpponentEvs: mode === 'evs',
          solveStreet: mode === 'street',
          pinHand: pin,
          onProgress: (p) => {
            if (!stale(myEpoch)) setSolveProgress(shown, p);
          },
        },
        controller.signal,
      )
      .then((result): Entry => {
        const heroActs = node.toAct === seat;
        const entry: Entry = {
          node,
          result,
          evsReady: heroActs || mode === 'evs' || Number.isFinite(result.summaryEv),
          solved: heroActs || mode !== 'node',
        };
        if (!stale(myEpoch)) {
          const old = cache.get(nodeKey);
          // A quick answer never replaces a solved one.
          if (!old || entry.solved || !old.solved)
            cache.set(nodeKey, entry, result.acting.index.length);
          if (mode === 'evs') notify();
        }
        return entry;
      })
      .finally(() => {
        if (jobs.get(jobKey)?.controller === controller) jobs.delete(jobKey);
        if (!stale(myEpoch)) setSolveProgress(shown, null);
      });
    // A job nobody waits for any more is cancelled; its rejection is then not an error.
    promise.catch(() => {});
    jobs.set(jobKey, { controller, promise, holders: new Set([holder]) });
    return promise;
  }

  /** Cancels the jobs `channel` no longer asks for. */
  function retain(channel: string, keep: readonly string[]): void {
    for (const [key, job] of jobs) {
      if (keep.includes(key) || !job.holders.delete(channel)) continue;
      if (job.holders.size === 0) {
        job.controller.abort();
        jobs.delete(key);
      }
    }
  }

  /** A newer request on a channel supersedes the older one. */
  function open(channel: string | undefined): () => void {
    if (channel === undefined) return () => {};
    const mine = ++serial;
    latest.set(channel, mine);
    return () => {
      if (latest.get(channel) !== mine) throw new SupersededError();
    };
  }

  /**
   * The node's answer. `evs` also starts the opponent's EV pass in the background when the node is an
   * opponent's; Practice (no channel) instead starts the street's pass when it lands on an opponent
   * node, so the hero node after it is ready when it comes.
   */
  async function entry(
    spotId: string,
    path: ActionPath,
    channel: string | undefined,
    wantEvs: boolean,
    pin?: number,
  ): Promise<Entry> {
    const nodeKey = cacheKey(progressKey(spotId, path), pin);
    const holder = channel ?? '*';
    const node = nodeAt(getSpot(spotId), path);
    if (node.toAct === null) throw new Error('This node has no decision to solve.');
    const opponentActs = node.toAct !== heroSeat;
    const evsJob = opponentActs && wantEvs;
    if (channel !== undefined)
      retain(channel, evsJob ? [`node|${nodeKey}`, `evs|${nodeKey}`] : [`node|${nodeKey}`]);
    for (;;) {
      const myEpoch = epoch;
      try {
        let found = cache.get(nodeKey);
        if (!found) found = await start(spotId, path, 'node', holder, pin);
        if (opponentActs && !found.evsReady && evsJob) {
          void start(spotId, path, 'evs', holder, pin).catch(() => {});
        } else if (opponentActs && !found.solved && channel === undefined) {
          void start(spotId, path, 'street', holder, pin).catch(() => {});
        }
        return cache.get(nodeKey) ?? found;
      } catch (error) {
        if (stale(myEpoch) && isAbort(error)) continue; // the profile changed: ask again
        throw error;
      }
    }
  }

  async function answer<T>(
    channel: string | undefined,
    spotId: string,
    path: ActionPath,
    wantEvs: boolean,
    pin: number | undefined,
    build: (found: Entry) => Promise<T> | T,
  ): Promise<T> {
    const check = open(channel);
    try {
      const found = await entry(spotId, path, channel, wantEvs, pin);
      check();
      const out = await build(found);
      check();
      return out;
    } catch (error) {
      check(); // a cancelled job is a superseded request, not a failure
      throw error;
    }
  }

  // ---- decoding ----------------------------------------------------------------------------

  function classMap(board: NodeState['board']): ClassMap {
    const key = board.join('');
    let map = classMaps.get(key);
    if (!map) classMaps.set(key, (map = buildClassMap(board)));
    return map;
  }

  /** Every hand of the acting range, highest combo first (the order the mock uses). */
  function handsOf(found: Entry): Promise<HandStrategy[]> {
    found.hands ??= (async () => {
      const { acting, actions } = found.result;
      const { classOf, reps } = classMap(found.node.board);
      const n = acting.index.length;
      const out: HandStrategy[] = new Array<HandStrategy>(n);
      await eachInSlices(n, (k) => {
        const i = n - 1 - k;
        const id = acting.index[i] as number;
        const equity = acting.equity[i] as number;
        out[k] = {
          key: formatCards(handOfCombo(reps[classOf[id] as number] as number)),
          hand: handOfCombo(id),
          weight: acting.reach[i] as number,
          freqs: Array.from(acting.freqs.subarray(i * actions, (i + 1) * actions)),
          evs: Array.from(acting.evs.subarray(i * actions, (i + 1) * actions)),
          ...(Number.isNaN(equity) ? {} : { equity }),
        };
      });
      return out;
    })();
    return found.hands;
  }

  function summaryOf(found: Entry) {
    const { acting, actions, totalCombos, summaryEv } = found.result;
    const freqs = new Array<number>(actions).fill(0);
    acting.reach.forEach((w, i) => {
      for (let a = 0; a < actions; a++) {
        freqs[a] = (freqs[a] as number) + w * (acting.freqs[i * actions + a] as number);
      }
    });
    return {
      freqs: freqs.map((f) => (totalCombos > 0 ? f / totalCombos : 0)),
      totalCombos,
      ev: summaryEv,
    };
  }

  const playerOf = (found: Entry): Player => found.node.toAct as Player;

  return {
    id: 'engine',
    supportsFilterSpec: true,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    abandon() {
      retain('*', []);
    },
    noteFor(spotId, path, hand) {
      const shown = progressKey(spotId, path);
      const found = cache.get(cacheKey(shown, comboOfHand(hand))) ?? cache.get(shown);
      if (!found) return undefined;
      const { acting, actions, quality, seRoot } = found.result;
      const { classOf } = classMap(found.node.board);
      const cls = classOf[comboOfHand(hand)];
      const sums = new Array<number>(actions).fill(0);
      let weight = 0;
      acting.index.forEach((id, i) => {
        if (classOf[id] !== cls) return;
        const w = acting.reach[i] as number;
        weight += w;
        for (let a = 0; a < actions; a++)
          sums[a] = (sums[a] as number) + w * (acting.evs[i * actions + a] as number);
      });
      return { quality, seRoot, groupEvs: sums.map((x) => (weight > 0 ? x / weight : NaN)) };
    },
    cancel(channel) {
      latest.set(channel, ++serial);
      retain(channel, []);
    },
    dispose() {
      unsubscribe();
      listeners.clear();
      reset();
    },
    async listSpots() {
      return SPOTS;
    },
    async getNode(spotId, path) {
      return nodeAt(getSpot(spotId), path);
    },
    getStrategy(spotId, path, query: FilteredStrategyQuery = {}) {
      const { channel, filterSpec, handFilter, limit } = query;
      return answer(channel, spotId, path, true, undefined, async (found): Promise<NodeStrategy> => {
        let hands = await handsOf(found);
        const { board } = found.node;
        if (filterSpec) {
          hands = await filterInSlices(hands, (h) =>
            matchesFilter(h.hand, board, filterSpec, h.weight),
          );
        }
        if (handFilter) hands = await filterInSlices(hands, (h) => handFilter(h.hand));
        return {
          node: found.node,
          hands: limit === undefined ? hands : hands.slice(0, limit),
          summary: summaryOf(found),
          quality: found.result.quality,
          seRoot: found.result.seRoot,
          evsReady: found.evsReady,
        };
      });
    },
    getMatrix(spotId, path, selection: MatrixSelection, options?: RequestOptions) {
      return answer(options?.channel, spotId, path, true, undefined, (found): MatrixStats => {
        const { acting, actions } = found.result;
        found.matrixSource ??= {
          freqs: Float64Array.from(acting.freqs),
          evs: Float64Array.from(acting.evs),
        };
        return matrixStats(
          {
            actionCount: actions,
            ...found.matrixSource,
            forEach: (visit) =>
              acting.index.forEach((id, i) => visit(id, acting.reach[i] as number, i * actions)),
          },
          selection,
        );
      });
    },
    /** Any hand the board allows, including ones that reach the node rarely or never. */
    getHandStrategy(spotId, path, hand: Hand, options?: RequestOptions) {
      return answer(options?.channel, spotId, path, false, options?.pinHand && comboOfHand(options.pinHand), (found): HandStrategy | null => {
        const { acting, actions } = found.result;
        const id = comboOfHand(hand);
        let low = 0;
        let high = acting.index.length - 1;
        while (low < high) {
          const mid = (low + high) >> 1;
          if ((acting.index[mid] as number) < id) low = mid + 1;
          else high = mid;
        }
        if (acting.index[low] !== id) return null;
        const { classOf, reps } = classMap(found.node.board);
        const equity = acting.equity[low] as number;
        return {
          key: formatCards(handOfCombo(reps[classOf[id] as number] as number)),
          hand,
          weight: acting.reach[low] as number,
          freqs: Array.from(acting.freqs.subarray(low * actions, (low + 1) * actions)),
          evs: Array.from(acting.evs.subarray(low * actions, (low + 1) * actions)),
          ...(Number.isNaN(equity) ? {} : { equity }),
        };
      });
    },
    /**
     * Hero's range is filtered by its best response at the earlier hero decisions on the path, so a
     * drill dealt from it gets realistic hands; a node's own `weight`s carry the range forward instead.
     */
    async getRange(spotId, path, player, options?: RequestOptions) {
      return answer(options?.channel, spotId, path, false, undefined, async (found) => {
        const acting = playerOf(found) === player;
        const side = acting
          ? { index: found.result.acting.index, reach: found.result.acting.reach }
          : found.result.other;
        const weights = Float64Array.from(side.reach);
        if (player === heroSeat) {
          const spot = getSpot(spotId);
          for (let k = 0; k < path.length; k++) {
            const step = path[k] as string;
            if (isBoardStep(step)) continue;
            const before = nodeAt(spot, path.slice(0, k));
            if (before.toAct !== heroSeat) continue;
            const earlier = await entry(spotId, path.slice(0, k), undefined, false);
            const a = earlier.node.actions.findIndex((x) => x.id === step);
            const { index, freqs } = earlier.result.acting;
            const A = earlier.result.actions;
            const share = new Map<number, number>();
            index.forEach((id, i) => share.set(id, freqs[i * A + a] as number));
            side.index.forEach((id, i) => {
              weights[i] = (weights[i] as number) * (share.get(id) ?? 0);
            });
          }
        }
        const out: { hand: Hand; weight: number }[] = [];
        side.index.forEach((id, i) => {
          if ((weights[i] as number) > 0)
            out.push({ hand: handOfCombo(id), weight: weights[i] as number });
        });
        return out;
      });
    },
  };
}
