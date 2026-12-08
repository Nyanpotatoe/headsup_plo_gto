/*
 * Runs one engine request and ignores answers to earlier ones. `call` must be memoized by the
 * caller: a new function identity is a new request.
 */
import { useCallback, useEffect, useState } from 'react';

export interface CallState<T> {
  data: T | undefined;
  loading: boolean;
  error: Error | null;
  /** How long the last settled request took. */
  ms: number | null;
  retry: () => void;
}

interface Settled<T> {
  call: () => Promise<T>;
  attempt: number;
  data: T | undefined;
  error: Error | null;
  ms: number;
}

export function useEngineCall<T>(call: (() => Promise<T>) | null): CallState<T> {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  useEffect(() => {
    if (!call) return;
    let live = true;
    const start = performance.now();
    const done = (data: T | undefined, error: Error | null) => {
      if (live) setSettled({ call, attempt, data, error, ms: performance.now() - start });
    };
    call().then(
      (data) => done(data, null),
      (reason: unknown) =>
        done(undefined, reason instanceof Error ? reason : new Error(String(reason))),
    );
    return () => {
      live = false;
    };
  }, [call, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const current = settled !== null && settled.call === call && settled.attempt === attempt;
  return {
    // Keep the previous answer on screen while a new one loads.
    data: call ? settled?.data : undefined,
    loading: call !== null && !current,
    error: current ? settled.error : null,
    ms: settled?.ms ?? null,
    retry,
  };
}
