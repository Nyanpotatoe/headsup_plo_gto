/*
 * Stale-while-revalidate access to the provider. Arguments are compared by value, so callers may
 * pass freshly built paths and filters on every render.
 */
import { useEffect, useId, useState } from 'react';
import type { Hand, MatrixSelection } from '@/core';
import { useSolutionProvider } from './context';
import { matchesFilter } from './filter';
import type { HandFilterSpec } from './filter';
import type { RequestAwareProvider } from './requests';
import type { ActionPath, HandStrategy, NodeStrategy } from './types';
import { isSupersededError } from './workerClient';

export interface QueryState<T> {
  /** The previous answer while a new one is loading. */
  data: T | undefined;
  loading: boolean;
  error: Error | null;
}

type Run<A, T> = (provider: RequestAwareProvider, args: A, channel: string) => Promise<T>;

interface Settled<T> {
  key: string;
  provider: RequestAwareProvider;
  data: T | undefined;
  error: Error | null;
}

/** `run` must be a stable (module-level) function and `args` JSON-serializable. */
function useQuery<A, T>(args: A | null, run: Run<A, T>): QueryState<T> {
  const provider: RequestAwareProvider = useSolutionProvider();
  const channel = useId();
  const key = args === null ? null : JSON.stringify(args);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  // Bumped when the provider's answers change; the old data stays up while the new arrives.
  const [revision, setRevision] = useState(0);
  useEffect(() => provider.subscribe?.(() => setRevision((r) => r + 1)), [provider]);

  useEffect(() => {
    if (key === null) return;
    let live = true;
    run(provider, JSON.parse(key) as A, channel).then(
      (data) => {
        if (live) setSettled({ key, provider, data, error: null });
      },
      (reason: unknown) => {
        if (!live || isSupersededError(reason)) return;
        const error = reason instanceof Error ? reason : new Error(String(reason));
        setSettled((previous) => ({ key, provider, data: previous?.data, error }));
      },
    );
    return () => {
      live = false;
    };
  }, [key, provider, channel, run, revision]);

  const current = settled !== null && settled.key === key && settled.provider === provider;
  return {
    data: settled?.data,
    loading: key !== null && !current,
    error: current ? settled.error : null,
  };
}

const runSpots: Run<[], Awaited<ReturnType<RequestAwareProvider['listSpots']>>> = (provider) =>
  provider.listSpots();

export const useSpots = () => useQuery([], runSpots);

const runNode = (provider: RequestAwareProvider, [spotId, path]: [string, ActionPath]) =>
  provider.getNode(spotId, path);

export const useNode = (spotId: string, path: ActionPath) => useQuery([spotId, path], runNode);

type MatrixArgs = [string, ActionPath, MatrixSelection];

const runMatrix = (
  provider: RequestAwareProvider,
  [spotId, path, selection]: MatrixArgs,
  channel: string,
) => provider.getMatrix(spotId, path, selection, { channel });

export const useMatrix = (spotId: string, path: ActionPath, selection: MatrixSelection) =>
  useQuery<MatrixArgs, Awaited<ReturnType<typeof runMatrix>>>([spotId, path, selection], runMatrix);

type StrategyArgs = [string, ActionPath, HandFilterSpec | null];

async function runStrategy(
  provider: RequestAwareProvider,
  [spotId, path, spec]: StrategyArgs,
  channel: string,
): Promise<NodeStrategy> {
  const filterSpec = spec ?? undefined;
  const strategy = await provider.getStrategy(spotId, path, { filterSpec, channel });
  if (!filterSpec || provider.supportsFilterSpec) return strategy;
  const { board } = strategy.node;
  const hands = strategy.hands.filter((h) => matchesFilter(h.hand, board, filterSpec, h.weight));
  return { ...strategy, hands };
}

export const useNodeStrategy = (spotId: string, path: ActionPath, filterSpec?: HandFilterSpec) =>
  useQuery<StrategyArgs, NodeStrategy>([spotId, path, filterSpec ?? null], runStrategy);

type HandArgs = [string, ActionPath, Hand];

const runHand = (provider: RequestAwareProvider, [spotId, path, hand]: HandArgs, channel: string) =>
  provider.getHandStrategy(spotId, path, hand, { channel });

/** `data` is null with no hand selected, or when the provider has nothing for it. */
export function useHandStrategy(
  spotId: string,
  path: ActionPath,
  hand: Hand | null,
): QueryState<HandStrategy | null> {
  const args: HandArgs | null = hand ? [spotId, path, hand] : null;
  const state = useQuery<HandArgs, HandStrategy | null>(args, runHand);
  return hand ? state : { data: null, loading: false, error: null };
}
