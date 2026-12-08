import clsx from 'clsx';
import type { Board } from '@/core';
import { motionClass, motionDelay } from './motion';
import { CARD_SIZES, PlayingCard, type CardSize } from './PlayingCard';

export interface BoardCardsProps {
  board: Board;
  size?: CardSize;
  /** Newly dealt cards flip in, after any chips have been gathered. */
  animate?: boolean;
}

const SLOTS = [0, 1, 2, 3, 4] as const;

export function BoardCards({ board, size = 'md', animate = false }: BoardCardsProps) {
  return (
    <span role="group" aria-label="Board" className="inline-flex gap-1">
      {SLOTS.map((i) => {
        const card = board[i];
        return card ? (
          <PlayingCard
            key={card}
            card={card}
            size={size}
            className={animate ? motionClass('flip') : undefined}
            // By position, so that the delay of a card already on the table never changes.
            style={animate ? motionDelay(0.7 + i * 0.12) : undefined}
          />
        ) : (
          <span
            key={i}
            data-testid="board-slot"
            className={clsx(
              'shrink-0 rounded-sm border border-dashed border-border',
              CARD_SIZES[size],
            )}
          />
        );
      })}
    </span>
  );
}
