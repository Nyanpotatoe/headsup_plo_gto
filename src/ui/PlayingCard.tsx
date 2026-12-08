import clsx from 'clsx';
import type { CSSProperties } from 'react';
import type { Card, Rank, Suit } from '@/core';
import { SUIT_GLYPHS, cardName, suitColor } from './cardDisplay';

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

export const CARD_SIZES: Readonly<Record<CardSize, string>> = {
  xs: 'h-5 w-4 text-xs',
  sm: 'h-8 w-6 text-xs',
  md: 'h-11 w-8 text-base',
  lg: 'h-16 w-12 text-xl',
};

export type PlayingCardProps = {
  size?: CardSize;
  /** For placement and motion; the card's own look is fixed. */
  className?: string;
  style?: CSSProperties;
} & ({ card: Card; faceDown?: false } | { card?: Card; faceDown: true });

export function PlayingCard(props: PlayingCardProps) {
  const { card, size = 'md', faceDown, className, style } = props;
  const base = clsx(
    'inline-flex shrink-0 flex-col items-center justify-center rounded-sm font-semibold leading-none select-none',
    CARD_SIZES[size],
    className,
  );

  if (faceDown || !card) {
    return (
      <span
        role="img"
        aria-label="Face-down card"
        className={clsx(base, 'border-2 border-border bg-surface-2')}
        style={style}
      >
        <span aria-hidden="true" className="size-1.5 rotate-45 bg-text-muted/50" />
      </span>
    );
  }

  const rank = card[0] as Rank;
  const suit = card[1] as Suit;
  return (
    <span
      role="img"
      aria-label={cardName(rank, suit)}
      className={clsx(base, 'text-white')}
      style={{ ...style, backgroundColor: suitColor(suit) }}
    >
      <span aria-hidden="true">{rank}</span>
      <span aria-hidden="true" className={size === 'xs' ? 'text-[8px]' : 'text-xs'}>
        {SUIT_GLYPHS[suit]}
      </span>
    </span>
  );
}
