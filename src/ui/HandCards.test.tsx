import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseHand } from '@/core';
import { HandCards } from './HandCards';

describe('HandCards', () => {
  it('renders four cards sorted by rank', () => {
    render(<HandCards hand={parseHand('2c As Kd Kh')} />);
    expect(screen.getAllByRole('img').map((c) => c.getAttribute('aria-label'))).toEqual([
      'Ace of spades',
      'King of hearts',
      'King of diamonds',
      'Two of clubs',
    ]);
  });

  it('renders four backs when face down', () => {
    render(<HandCards faceDown />);
    expect(screen.getAllByRole('img', { name: 'Face-down card' })).toHaveLength(4);
  });
});
