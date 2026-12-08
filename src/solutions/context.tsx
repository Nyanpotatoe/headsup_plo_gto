import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { assert } from '@/lib';
import type { SolutionProvider } from './types';

export const SolutionProviderContext = createContext<SolutionProvider | null>(null);

export function SolutionProviderRoot({
  provider,
  children,
}: {
  provider: SolutionProvider;
  children: ReactNode;
}) {
  return <SolutionProviderContext value={provider}>{children}</SolutionProviderContext>;
}

export function useSolutionProvider(): SolutionProvider {
  const provider = useContext(SolutionProviderContext);
  assert(provider, 'useSolutionProvider must be used inside <SolutionProviderRoot>');
  return provider;
}
