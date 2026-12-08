import { buildInSlices, filterInSlices } from './chunked';
import { Lru } from './lru';
import { DEFAULT_MODEL_ID, getModel } from './models/registry';
import { handReader, rangeReader } from './packed';
import type { FilteredStrategyQuery, RequestAwareProvider } from './requests';
import { SPOTS, getSpot } from './spots';
import type { TransportFactory } from './transport';
import { nodeAt } from './tree';
import type { ActionPath, NodeStrategy } from './types';
import { createWorkerClient } from './workerClient';

export interface MockProviderOptions {
  modelId?: string;
  transport?: TransportFactory;
}

/** A preflop strategy holds 270k hands, so the cache is bounded by hands as well as by nodes. */
const CACHED_NODES = 20;
const CACHED_HANDS = 1_200_000;

/** Answers from a heuristic `StrategyModel` running in a Web Worker. */
export function createMockProvider(opts: MockProviderOptions = {}): RequestAwareProvider {
  const modelId = opts.modelId ?? DEFAULT_MODEL_ID;
  getModel(modelId);
  const client = createWorkerClient(opts.transport);
  const strategies = new Lru<NodeStrategy>(CACHED_NODES, CACHED_HANDS);

  async function baseStrategy(
    spotId: string,
    path: ActionPath,
    { filterSpec, channel }: FilteredStrategyQuery,
  ): Promise<NodeStrategy> {
    const key = JSON.stringify([spotId, path, filterSpec ?? null]);
    const cached = strategies.get(key);
    if (cached) {
      if (channel !== undefined) client.cancel(channel);
      return cached;
    }
    const payload = { spotId, path, modelId, filterSpec };
    const { node, hands, summary } = await client.request('getStrategy', payload, channel);
    const strategy = {
      node,
      summary,
      hands: await buildInSlices(hands.combos.length, handReader(hands)),
    };
    strategies.set(key, strategy, strategy.hands.length);
    return strategy;
  }

  return {
    id: 'mock',
    supportsFilterSpec: true,
    cancel: client.cancel,
    async listSpots() {
      return SPOTS;
    },
    async getNode(spotId, path) {
      return nodeAt(getSpot(spotId), path);
    },
    async getStrategy(spotId, path, query = {}) {
      const base = await baseStrategy(spotId, path, query);
      const { handFilter, limit } = query;
      if (!handFilter && limit === undefined) return base;
      const kept = handFilter
        ? await filterInSlices(base.hands, (h) => handFilter(h.hand))
        : base.hands;
      return { ...base, hands: kept.slice(0, limit) };
    },
    getMatrix(spotId, path, selection, options) {
      return client.request('getMatrix', { spotId, path, modelId, selection }, options?.channel);
    },
    getHandStrategy(spotId, path, hand, options) {
      return client.request('getHandStrategy', { spotId, path, modelId, hand }, options?.channel);
    },
    async getRange(spotId, path, player, options) {
      const payload = { spotId, path, modelId, player };
      const range = await client.request('getRange', payload, options?.channel);
      return buildInSlices(range.combos.length, rangeReader(range));
    },
  };
}
