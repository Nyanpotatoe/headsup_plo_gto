import { useEffect, useState } from 'react';
import { useSolutionProvider } from '@/solutions';
import type { ActionPath, NodeState } from '@/solutions';

export interface NodeChain {
  spotId: string;
  path: ActionPath;
  /** `nodes[i]` is the node after i steps; the last one is the current node. */
  nodes: readonly NodeState[];
  node: NodeState;
}

export interface NodeChainState {
  /** The previous chain while a new one is loading. */
  chain: NodeChain | undefined;
  error: Error | null;
}

/** Every node along the path, which the action strip needs to name each past decision. */
export function useNodeChain(spotId: string | undefined, path: ActionPath): NodeChainState {
  const provider = useSolutionProvider();
  const key = spotId === undefined ? null : JSON.stringify([spotId, path]);
  const [settled, setSettled] = useState<NodeChainState & { key: string | null }>({
    key: null,
    chain: undefined,
    error: null,
  });

  useEffect(() => {
    if (key === null) return;
    let live = true;
    const [id, steps] = JSON.parse(key) as [string, string[]];
    const prefixes = Array.from({ length: steps.length + 1 }, (_, i) => steps.slice(0, i));
    Promise.all(prefixes.map((prefix) => provider.getNode(id, prefix))).then(
      (nodes) => {
        const node = nodes[steps.length] as NodeState;
        if (live) setSettled({ key, chain: { spotId: id, path: steps, nodes, node }, error: null });
      },
      (reason: unknown) => {
        const error = reason instanceof Error ? reason : new Error(String(reason));
        if (live) setSettled({ key, chain: undefined, error });
      },
    );
    return () => {
      live = false;
    };
  }, [key, provider]);

  return { chain: settled.chain, error: settled.key === key ? settled.error : null };
}
