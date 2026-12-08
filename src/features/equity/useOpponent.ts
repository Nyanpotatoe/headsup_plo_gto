import { useMemo } from 'react';
import { useEngineClient } from '@/engine/context';
import type { EngineClient } from '@/engine/types';
import { useSolutionProvider, type ActionPath, type SolutionProvider } from '@/solutions';
import { COMBO_COUNT, comboOfHand } from '@/solutions/combos';
import { useEngineCall } from './useEngineCall';

export type OpponentSpec =
  | { kind: 'random' }
  | { kind: 'top'; pct: number }
  | { kind: 'study'; spotId: string; path: ActionPath };

function makeCall(
  s: OpponentSpec,
  client: EngineClient,
  provider: SolutionProvider,
): (() => Promise<Float32Array>) | null {
  if (s.kind === 'random') return async () => new Float32Array(COMBO_COUNT).fill(1);
  if (s.kind === 'top') return client.available ? () => client.topRange(s.pct / 100) : null;
  return async () => {
    const node = await provider.getNode(s.spotId, s.path);
    if (!node.toAct) throw new Error('This node has no opponent range.');
    const range = await provider.getRange(s.spotId, s.path, node.toAct === 'SB' ? 'BB' : 'SB');
    const weights = new Float32Array(COMBO_COUNT);
    for (const { hand, weight } of range) weights[comboOfHand(hand)] = weight;
    return weights;
  };
}

/** The opponent range as the engine wants it: one weight per combo id. */
export function useOpponentWeights(spec: OpponentSpec) {
  const client = useEngineClient();
  const provider = useSolutionProvider();
  const key = JSON.stringify(spec);

  const call = useMemo(
    () => makeCall(JSON.parse(key) as OpponentSpec, client, provider),
    [key, client, provider],
  );

  const state = useEngineCall(call);
  // A finished range for an older spec must not be paired with the new one.
  return {
    weights: state.loading ? null : (state.data ?? null),
    error: state.error,
    retry: state.retry,
  };
}
