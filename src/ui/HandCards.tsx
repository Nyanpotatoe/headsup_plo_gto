import { sortByRankDesc, type Hand } from '@/core';
import { motionClass, motionDelay, type CardMotion } from './motion';
import { PlayingCard, type CardSize } from './PlayingCard';

export type HandCardsProps = {
  size?: CardSize;
  /** How the cards arrive when they first appear; they never move without it. */
  motion?: CardMotion;
  /** Wait before the first card moves, in multiples of the motion duration. */
  delay?: number;
} & ({ hand: Hand; faceDown?: false } | { hand?: Hand; faceDown: true });

const SLOTS = [0, 1, 2, 3] as const;

/** Four cards in matrix order (rank descending), so positions match the suit selector. */
export function HandCards({ hand, size = 'md', faceDown, motion, delay = 0 }: HandCardsProps) {
  const cards = hand && !faceDown ? sortByRankDesc(hand) : null;
  return (
    <span className="inline-flex gap-px">
      {SLOTS.map((i) => {
        const card = cards?.[i];
        const moving = motion && {
          className: motionClass(motion),
          style: motionDelay(delay + i * 0.12),
        };
        return card ? (
          <PlayingCard key={card} card={card} size={size} {...moving} />
        ) : (
          <PlayingCard key={i} faceDown size={size} {...moving} />
        );
      })}
    </span>
  );
}
