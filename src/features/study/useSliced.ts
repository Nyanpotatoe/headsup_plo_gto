import { useEffect, useState } from 'react';

export interface SlicedState<O> {
  /** The previous result while the next one is being computed. */
  result: O | undefined;
  busy: boolean;
}

/**
 * Runs a sliced main-thread computation per input object. `compute` and `cache` must be
 * module-level; results are cached per input, so returning to a cached node is instant.
 */
export function useSliced<I extends object, O>(
  input: I | undefined,
  compute: (input: I, isLive: () => boolean) => Promise<O>,
  cache: WeakMap<I, O>,
): SlicedState<O> {
  const [latest, setLatest] = useState<{ input: I; result: O } | null>(null);
  const cached = input && cache.get(input);

  useEffect(() => {
    if (!input) return;
    let live = true;
    const known = cache.get(input);
    const pending = known !== undefined ? Promise.resolve(known) : compute(input, () => live);
    pending.then(
      (result) => {
        cache.set(input, result);
        if (live) setLatest({ input, result });
      },
      (error: unknown) => {
        // An abandoned run rejects by design; anything else is a real bug.
        if (live) throw error;
      },
    );
    return () => {
      live = false;
    };
  }, [input, compute, cache]);

  if (cached !== undefined) return { result: cached, busy: false };
  const current = latest !== null && latest.input === input;
  return { result: latest?.result, busy: input !== undefined && !current };
}
