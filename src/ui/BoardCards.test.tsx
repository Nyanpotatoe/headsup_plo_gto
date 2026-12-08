import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseCards } from '@/core';
import { BoardCards } from './BoardCards';

describe('BoardCards', () => {
  it.each([0, 3, 5])('shows %i cards and placeholders for the rest', (count) => {
    render(<BoardCards board={parseCards('Ks7d2c9h4s').slice(0, count)} />);
    expect(screen.queryAllByRole('img')).toHaveLength(count);
    expect(screen.queryAllByTestId('board-slot')).toHaveLength(5 - count);
  });
});
