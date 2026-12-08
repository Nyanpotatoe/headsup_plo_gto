/* Transitions of the matrix selection (DESIGN_RULES §4.5). */
import type { MatrixCell, MatrixSelection } from '@/core';
import { ANY_SUITS, sanitizeSelection } from '@/ui';

/** A new cell resets the narrower levels; pattern and merge are kept. */
export const withCell = (s: MatrixSelection, cell: MatrixCell | null): MatrixSelection =>
  sanitizeSelection({ ...s, cell, low: null, suits: ANY_SUITS });

export const withLow = (s: MatrixSelection, low: string | null): MatrixSelection =>
  sanitizeSelection({ ...s, low });

export const withMerged = (s: MatrixSelection, merged: boolean): MatrixSelection =>
  sanitizeSelection({ ...s, merged });

/** Whether anything narrows the range. `merged` alone is a view setting. */
export const isNarrowed = (s: MatrixSelection): boolean =>
  s.cell !== null || s.low !== null || !!s.pattern || s.suits.some((suit) => suit !== null);

export const clearedSelection = (s: MatrixSelection): MatrixSelection => ({
  cell: null,
  low: null,
  suits: ANY_SUITS,
  pattern: null,
  merged: s.merged,
});

/** Esc clears the innermost level first; null when there is nothing left to clear. */
export function escapeSelection(s: MatrixSelection): MatrixSelection | null {
  if (s.suits.some((suit) => suit !== null)) return { ...s, suits: ANY_SUITS };
  if (s.pattern) return { ...s, pattern: null };
  if (s.low !== null) return { ...s, low: null };
  if (s.cell !== null) return { ...s, cell: null };
  return null;
}

/** 'AKs · QJ · double-suited' */
export function describeSelection(s: MatrixSelection): string {
  const cell = s.merged ? s.cell?.slice(0, 2) : s.cell;
  const suits = s.suits.some((x) => x !== null)
    ? `suits ${s.suits.map((x) => x ?? 'x').join('')}`
    : null;
  return [cell, s.low, s.pattern, suits].filter(Boolean).join(' · ');
}
