import type { DrawTag, MadeHandClass, PreflopTag } from '@/core';
import type { Action } from '@/solutions';

export const PREFLOP_LABELS: Readonly<Record<PreflopTag, string>> = {
  AAxx: 'AAxx',
  KKxx: 'KKxx',
  QQxx: 'QQxx',
  pair: 'One pair',
  'two-pair': 'Two pair',
  'double-suited': 'Double-suited',
  'single-suited': 'Single-suited',
  'three-suited': '3-suited',
  rainbow: 'Rainbow',
  monotone: 'Monotone',
  rundown: 'Rundown',
  broadway: 'Broadway',
  'ace-suited': 'Suited ace',
  dangler: 'Dangler',
  trips: 'Trips in hand',
};

export const MADE_LABELS: Readonly<Record<MadeHandClass, string>> = {
  'straight-flush': 'Straight flush',
  quads: 'Quads',
  'full-house': 'Full house',
  flush: 'Flush',
  straight: 'Straight',
  set: 'Set',
  trips: 'Trips',
  'two-pair': 'Two pair',
  overpair: 'Overpair',
  'top-pair': 'Top pair',
  'middle-pair': 'Middle pair',
  'bottom-pair': 'Bottom pair',
  underpair: 'Underpair',
  'ace-high': 'Ace high',
  'no-made-hand': 'No made hand',
};

export const DRAW_LABELS: Readonly<Record<DrawTag, string>> = {
  'nut-flush-draw': 'Nut flush draw',
  'flush-draw': 'Flush draw',
  'backdoor-flush-draw': 'Backdoor flush draw',
  wrap: 'Wrap',
  'open-ender': 'Open-ender',
  gutshot: 'Gutshot',
  'backdoor-straight-draw': 'Backdoor straight draw',
};

/** Column-header form of an action: 'Fold', 'B33', 'Pot', 'All-in'. */
export function shortActionLabel(action: Action): string {
  if (action.kind === 'allin') return 'All-in';
  if (action.kind !== 'bet' && action.kind !== 'raise') {
    return action.label.split(' ')[0] ?? action.label;
  }
  const pct = Math.round((action.sizeFrac ?? 0) * 100);
  if (pct === 100) return 'Pot';
  return `${action.kind === 'bet' ? 'B' : 'R'}${pct}`;
}
