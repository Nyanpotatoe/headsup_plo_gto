/* The URL query is the source of truth for the spot, the path and the matrix selection. */
import {
  EMPTY_SELECTION,
  MATRIX_CELLS,
  SUITS,
  lowPairOptions,
  parseHand,
  sortByRankDesc,
} from '@/core';
import type { Hand, MatrixSelection, Suit, SuitPattern } from '@/core';
import type { ActionPath } from '@/solutions';
import { ANY_SUITS } from '@/ui';

export interface StudyQuery {
  /** null = not in the URL; the page falls back to the provider's first spot. */
  spotId: string | null;
  path: ActionPath;
  selection: MatrixSelection;
  /** A hand to preselect, as Practice links do. Read once: navigating on drops it from the URL. */
  hand?: Hand;
}

const PATTERNS: readonly SuitPattern[] = [
  'double-suited',
  'single-suited',
  'three-suited',
  'rainbow',
  'monotone',
];

function parseSuits(text: string | null): readonly (Suit | null)[] {
  const parts = text?.split(',') ?? [];
  if (parts.length !== 4) return ANY_SUITS;
  return parts.map((p) => (SUITS.includes(p as Suit) ? (p as Suit) : null));
}

/** Four cards in the range's own order, or nothing. */
function parseLinkedHand(text: string | null): Hand | undefined {
  if (text === null) return undefined;
  try {
    return sortByRankDesc(parseHand(text)) as unknown as Hand;
  } catch {
    return undefined;
  }
}

/** Unknown values are ignored. A well-formed but unsatisfiable selection is kept (and flagged). */
export function parseStudyQuery(search: string): StudyQuery {
  const params = new URLSearchParams(search);
  const cellParam = params.get('cell');
  const cell = cellParam !== null && MATRIX_CELLS.includes(cellParam) ? cellParam : null;
  const lowParam = params.get('low');
  const low =
    cell !== null && lowParam !== null && lowPairOptions(cell).includes(lowParam) ? lowParam : null;
  const pattern = PATTERNS.find((p) => p === params.get('pattern')) ?? null;
  return {
    spotId: params.get('spot'),
    path: (params.get('path') ?? '').split('.').filter(Boolean),
    hand: parseLinkedHand(params.get('hand')),
    selection: {
      ...EMPTY_SELECTION,
      cell,
      low,
      suits: parseSuits(params.get('suits')),
      pattern,
      merged: params.get('merged') === '1',
    },
  };
}

/** The query string without the leading `?`, with `:` and `,` left readable. */
export function formatStudyQuery({ spotId, path, selection }: StudyQuery): string {
  const { cell, low, suits, pattern, merged } = selection;
  const entries: [string, string | null][] = [
    ['spot', spotId],
    ['path', path.length > 0 ? path.join('.') : null],
    ['cell', cell],
    ['low', low],
    ['suits', suits.some((s) => s !== null) ? suits.map((s) => s ?? '').join(',') : null],
    ['pattern', pattern ?? null],
    ['merged', merged ? '1' : null],
  ];
  return entries
    .flatMap(([key, value]) =>
      value === null
        ? []
        : [`${key}=${encodeURIComponent(value).replace(/%3A/g, ':').replace(/%2C/g, ',')}`],
    )
    .join('&');
}
