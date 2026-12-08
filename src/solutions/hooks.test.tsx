import { renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_SELECTION, parseHand } from '@/core';
import type { Hand } from '@/core';
import { SolutionProviderRoot } from './context';
import { createFixtureProvider } from './fixture';
import { useHandStrategy, useMatrix, useNode, useNodeStrategy, useSpots } from './hooks';
import { createMockProvider } from './mockProvider';
import type { SolutionProvider } from './types';

const wrapperFor =
  (provider: SolutionProvider) =>
  ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <SolutionProviderRoot provider={provider}>{children}</SolutionProviderRoot>
    </StrictMode>
  );

describe('solution hooks', () => {
  const fixture = createFixtureProvider();
  const wrapper = wrapperFor(fixture);

  it('loads spots, nodes and matrices', async () => {
    const { result } = renderHook(
      () => ({
        spots: useSpots(),
        node: useNode('fixture', ['r100']),
        matrix: useMatrix('fixture', [], { ...EMPTY_SELECTION, cell: 'AA' }),
      }),
      { wrapper },
    );
    expect(result.current.node).toMatchObject({ data: undefined, loading: true, error: null });
    await waitFor(() => expect(result.current.matrix.loading).toBe(false));
    expect(result.current.spots.data?.[0]?.id).toBe('fixture');
    expect(result.current.node.data?.toAct).toBe('BB');
    expect(result.current.matrix.data?.lowPairs.length).toBeGreaterThan(0);
  });

  it('keeps old data while loading and compares paths by value', async () => {
    const getNode = vi.spyOn(fixture, 'getNode');
    const { result, rerender } = renderHook(
      ({ path }: { path: string[] }) => useNode('fixture', [...path]),
      { wrapper, initialProps: { path: [] as string[] } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    const calls = getNode.mock.calls.length;
    rerender({ path: [] });
    expect(getNode).toHaveBeenCalledTimes(calls);
    rerender({ path: ['r100'] });
    expect(result.current).toMatchObject({ loading: true, data: { toAct: 'SB' } });
    await waitFor(() => expect(result.current.data?.toAct).toBe('BB'));
    getNode.mockRestore();
  });

  it('reports errors and clears them on the next good request', async () => {
    const { result, rerender } = renderHook(({ path }) => useNode('fixture', path), {
      wrapper,
      initialProps: { path: ['zz'] },
    });
    await waitFor(() => expect(result.current.error?.message).toContain('path not in fixture'));
    expect(result.current.loading).toBe(false);
    rerender({ path: [] });
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.data).toBeDefined());
  });

  it('filters on this thread for providers that ignore filterSpec', async () => {
    const { result } = renderHook(() => useNodeStrategy('fixture', [], { containsRanks: 'AA' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.data).toBeDefined());
    const hands = result.current.data?.hands ?? [];
    expect(hands.length).toBeGreaterThan(0);
    expect(hands.every((h) => h.hand.filter((c) => c.startsWith('A')).length >= 2)).toBe(true);
  });

  it('answers null for no hand and looks one up otherwise', async () => {
    const { result, rerender } = renderHook(
      ({ hand }: { hand: Hand | null }) => useHandStrategy('fixture', [], hand),
      { wrapper, initialProps: { hand: null as Hand | null } },
    );
    expect(result.current).toEqual({ data: null, loading: false, error: null });
    rerender({ hand: parseHand('AsAhKsKh') });
    await waitFor(() => expect(result.current.data?.freqs).toEqual([0, 0, 1]));
    rerender({ hand: null });
    expect(result.current.data).toBeNull();
  });

  it('settles on the latest request with the worker-backed provider', async () => {
    const { result, rerender } = renderHook(
      ({ ranks }) => useNodeStrategy('hu-100', [], { containsRanks: ranks }),
      { wrapper: wrapperFor(createMockProvider()), initialProps: { ranks: 'AAAA' } },
    );
    rerender({ ranks: 'KKKK' });
    rerender({ ranks: 'QQQQ' });
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 10_000 });
    expect(result.current.error).toBeNull();
    expect(result.current.data?.hands.map((h) => h.hand.join(''))).toEqual(['QsQhQdQc']);
  });
});
