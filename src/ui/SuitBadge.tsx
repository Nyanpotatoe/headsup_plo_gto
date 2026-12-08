import type { Suit } from '@/core';
import { SUIT_GLYPHS, SUIT_NAMES, suitColor } from './cardDisplay';

/** White glyph on the suit color, as on the cards: a spade-colored glyph would vanish on dark. */
export function SuitBadge({ suit }: { suit: Suit }) {
  return (
    <span
      role="img"
      aria-label={SUIT_NAMES[suit]}
      className="inline-flex size-5 items-center justify-center rounded-sm text-xs text-white"
      style={{ backgroundColor: suitColor(suit) }}
    >
      {SUIT_GLYPHS[suit]}
    </span>
  );
}
