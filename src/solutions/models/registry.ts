import { assert } from '@/lib';
import { HeuristicModel } from './heuristic';
import type { StrategyModel } from './types';
import { UniformModel } from './uniform';

const MODELS: readonly StrategyModel[] = [UniformModel, HeuristicModel];

export const DEFAULT_MODEL_ID: string = 'heuristic';

export function getModel(id: string): StrategyModel {
  const model = MODELS.find((m) => m.id === id);
  assert(model, `unknown strategy model: "${id}"`);
  return model;
}
