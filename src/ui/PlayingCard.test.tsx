import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PlayingCard } from './PlayingCard';

describe('PlayingCard', () => {
  it('shows rank and suit on a suit-colored background', () => {
    render(<PlayingCard card="Ah" />);
    const card = screen.getByRole('img', { name: 'Ace of hearts' });
    expect(card).toHaveTextContent('A');
    expect(card.getAttribute('style')).toContain('var(--color-suit-h)');
  });

  it('hides the card when face down', () => {
    render(<PlayingCard card="Ah" faceDown />);
    expect(screen.getByRole('img', { name: 'Face-down card' })).not.toHaveTextContent('A');
  });
});
