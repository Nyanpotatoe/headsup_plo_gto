/* The Equity screen's state lives in the URL query: ?hand=AsKhQdJc&board=Ks7d2c&opp=top:30 */
import { parseCards, parseHand, sortByRankDesc } from '@/core';
import type { Board, Hand } from '@/core';
import type { ActionPath } from '@/solutions';
import type { OpponentSpec } from './useOpponent';

export interface EquityQuery {
  hand: Hand | null;
  board: Board;
  opponent: OpponentSpec;
}

export const TOP_MIN = 5;
export const TOP_MAX = 100;
export const DEFAULT_TOP = 30;

export function parseEquityQuery(search: string): EquityQuery {
  const params = new URLSearchParams(search);
  let hand: Hand | null = null;
  try {
    hand = sortByRankDesc(parseHand(params.get('hand') ?? '')) as unknown as Hand;
  } catch {
    /* absent or malformed: no hand yet */
  }
  let board: Board = [];
  try {
    const cards = parseCards(params.get('board') ?? '');
    const used = new Set<string>(hand ?? []);
    const ok = [0, 3, 4, 5].includes(cards.length) && cards.every((c) => !used.has(c));
    if (ok && new Set(cards).size === cards.length) board = cards;
  } catch {
    /* malformed: no board */
  }
  const opp = params.get('opp') ?? 'random';
  const spotId = params.get('spot');
  let opponent: OpponentSpec = { kind: 'random' };
  if (opp === 'study' && spotId) {
    opponent = {
      kind: 'study',
      spotId,
      path: (params.get('path') ?? '').split('.').filter(Boolean),
    };
  } else if (opp.startsWith('top:')) {
    const pct = Number(opp.slice(4));
    if (Number.isFinite(pct))
      opponent = { kind: 'top', pct: Math.min(TOP_MAX, Math.max(TOP_MIN, Math.round(pct))) };
  }
  return { hand, board, opponent };
}

export function formatEquityQuery({ hand, board, opponent }: EquityQuery): string {
  const entries: [string, string | null][] = [
    ['hand', hand ? hand.join('') : null],
    ['board', board.length > 0 ? board.join('') : null],
    [
      'opp',
      opponent.kind === 'top' ? `top:${opponent.pct}` : opponent.kind === 'study' ? 'study' : null,
    ],
    ['spot', opponent.kind === 'study' ? opponent.spotId : null],
    [
      'path',
      opponent.kind === 'study' && opponent.path.length > 0 ? opponent.path.join('.') : null,
    ],
  ];
  return entries
    .flatMap(([k, v]) => (v === null ? [] : [`${k}=${encodeURIComponent(v).replace(/%3A/g, ':')}`]))
    .join('&');
}

/** Link from a Study position to the Equity screen, with the opponent range taken from it. */
export function equityLink(hand: Hand, board: Board, spotId: string, path: ActionPath): string {
  return `/equity?${formatEquityQuery({ hand, board, opponent: { kind: 'study', spotId, path } })}`;
}
