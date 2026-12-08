import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SolutionProviderRoot, useSolutionProvider } from './context';
import { createFixtureProvider } from './fixture';

describe('useSolutionProvider', () => {
  it('returns the provider from the root', () => {
    const provider = createFixtureProvider();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SolutionProviderRoot provider={provider}>{children}</SolutionProviderRoot>
    );
    expect(renderHook(useSolutionProvider, { wrapper }).result.current).toBe(provider);
  });

  it('throws outside a root', () => {
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(useSolutionProvider)).toThrow('SolutionProviderRoot');
    silence.mockRestore();
  });
});
