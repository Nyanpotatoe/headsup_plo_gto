import { createFixtureProvider } from './fixture';
import { createMockProvider } from './mockProvider';
import type { SolutionProvider } from './types';

export * from './types';
export * from './context';
export * from './spots';
export * from './tree';
export * from './hooks';
export * from './models/types';
export { UniformModel } from './models/uniform';
export { DEFAULT_MODEL_ID, getModel } from './models/registry';
export { eachInSlices } from './chunked';
export { computeFeatures } from './features';
export { matchesFilter } from './filter';
export type { HandFilterSpec } from './filter';
export type { MockProviderOptions } from './mockProvider';
export type { FilteredStrategyQuery, RequestAwareProvider, RequestOptions } from './requests';
export { SupersededError, isSupersededError } from './workerClient';
export { createFixtureProvider, createMockProvider };

export function createDefaultProvider(): SolutionProvider {
  return createMockProvider();
}
