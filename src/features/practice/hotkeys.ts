import type { Action, ActionKind } from '@/solutions';

const AGGRESSIVE: readonly ActionKind[] = ['bet', 'raise', 'allin'];

/** The action each letter stands for at this node, where there is one. */
function letterActions(actions: readonly Action[]): Readonly<Record<string, Action | undefined>> {
  const aggressive = actions.filter((a) => AGGRESSIVE.includes(a.kind));
  return {
    f: actions.find((a) => a.kind === 'fold'),
    c: actions.find((a) => a.kind === 'check' || a.kind === 'call'),
    r: [...aggressive].sort((a, b) => b.amount - a.amount)[0],
  };
}

/** `1..n` pick the buttons left to right; F folds, C checks or calls, R takes the largest size. */
export function actionForKey(key: string, actions: readonly Action[]): Action | null {
  if (/^[1-9]$/.test(key)) return actions[Number(key) - 1] ?? null;
  return letterActions(actions)[key.toLowerCase()] ?? null;
}

export function hintsFor(action: Action, actions: readonly Action[]): readonly string[] {
  const letters = Object.entries(letterActions(actions))
    .filter(([, bound]) => bound?.id === action.id)
    .map(([letter]) => letter.toUpperCase());
  return [String(actions.indexOf(action) + 1), ...letters];
}
