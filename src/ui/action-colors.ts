import type { Action, ActionKind } from '@/solutions';

export interface FrequencySegment {
  /** Share of the bar, 0..1. */
  value: number;
  /** Any CSS color, normally a token such as `var(--color-action-fold)`. */
  color: string;
  label: string;
}

const AGGRESSIVE_STEPS = 4;

const isSized = (kind: ActionKind): boolean => kind === 'bet' || kind === 'raise';

export function actionColor(action: Action, nodeActions: readonly Action[]): string {
  if (action.kind === 'fold') return 'var(--color-action-fold)';
  if (action.kind === 'check' || action.kind === 'call') return 'var(--color-action-passive)';
  if (action.kind === 'allin') return 'var(--color-action-allin)';
  const smaller = new Set(
    nodeActions.filter((a) => isSized(a.kind) && a.amount < action.amount).map((a) => a.amount),
  );
  return `var(--color-action-agg-${Math.min(smaller.size + 1, AGGRESSIVE_STEPS)})`;
}

/** One segment per node action, in node order. `freqs` aligns with `actions`. */
export function actionSegments(
  actions: readonly Action[],
  freqs: readonly number[],
): FrequencySegment[] {
  return actions.map((action, i) => ({
    value: freqs[i] ?? 0,
    color: actionColor(action, actions),
    label: action.label,
  }));
}
