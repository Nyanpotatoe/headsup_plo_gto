/* Progress of the engine jobs the provider has running, by node, for the panels that show it. */
import { create } from 'zustand';
import type { ActionPath } from '@/solutions/types';

export const progressKey = (spotId: string, path: ActionPath): string =>
  `${spotId}|${path.join('.')}`;

export const useSolveProgressStore = create<{ byNode: Readonly<Record<string, number>> }>()(() => ({
  byNode: {},
}));

export function setSolveProgress(key: string, progress: number | null): void {
  useSolveProgressStore.setState(({ byNode }) => {
    const { [key]: _gone, ...rest } = byNode;
    return { byNode: progress === null ? rest : { ...rest, [key]: progress } };
  });
}

/** 0..1 while the engine solves this node, undefined otherwise. */
export const useSolveProgress = (spotId: string, path: ActionPath): number | undefined =>
  useSolveProgressStore((s) => s.byNode[progressKey(spotId, path)]);
