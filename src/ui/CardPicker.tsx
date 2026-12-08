import clsx from 'clsx';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { RANKS, type Card, type Rank, type Suit } from '@/core';
import { SUIT_GLYPHS, SUIT_ORDER, cardName, suitColor } from './cardDisplay';
import { gridIndex } from './keyNav';

const RANKS_DESC: readonly Rank[] = [...RANKS].reverse();
const GRID: readonly { card: Card; rank: Rank; suit: Suit }[] = SUIT_ORDER.flatMap((suit) =>
  RANKS_DESC.map((rank) => ({ card: `${rank}${suit}` as const, rank, suit })),
);

export interface CardPickerProps {
  selected: readonly Card[];
  /** Dead cards: visible but not selectable. */
  disabled?: readonly Card[];
  /** Selection limit. With `max={1}` a new pick replaces the old one. */
  max: number;
  onChange: (selected: Card[]) => void;
}

export function CardPicker({ selected, disabled, max, onChange }: CardPickerProps) {
  const [active, setActive] = useState(0);
  const chosen = useMemo(() => new Set(selected), [selected]);
  const dead = useMemo(() => new Set(disabled), [disabled]);
  const full = selected.length >= max;

  const toggle = (card: Card) => {
    if (dead.has(card)) return;
    if (chosen.has(card)) onChange(selected.filter((c) => c !== card));
    else if (!full) onChange([...selected, card]);
    else if (max === 1) onChange([card]);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = gridIndex(e.key, active, RANKS_DESC.length, GRID.length);
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    e.currentTarget.querySelectorAll('button')[next]?.focus();
  };

  return (
    <div
      role="group"
      aria-label="Card picker"
      onKeyDown={onKeyDown}
      className="grid w-max grid-cols-13 gap-1"
    >
      {GRID.map(({ card, rank, suit }, i) => {
        const isSelected = chosen.has(card);
        const isDead = dead.has(card);
        const blocked = !isSelected && full && max > 1;
        return (
          <button
            key={card}
            type="button"
            aria-label={cardName(rank, suit)}
            aria-pressed={isSelected}
            aria-disabled={isDead || blocked || undefined}
            tabIndex={i === active ? 0 : -1}
            onFocus={() => setActive(i)}
            onClick={() => toggle(card)}
            style={{ backgroundColor: suitColor(suit) }}
            className={clsx(
              'flex h-9 w-7 cursor-pointer flex-col items-center justify-center rounded-sm text-xs leading-none font-semibold text-white',
              isSelected && 'ring-2 ring-text ring-inset',
              isDead && 'cursor-default opacity-20',
              blocked && 'cursor-default opacity-50',
            )}
          >
            <span>{rank}</span>
            <span>{SUIT_GLYPHS[suit]}</span>
          </button>
        );
      })}
    </div>
  );
}
