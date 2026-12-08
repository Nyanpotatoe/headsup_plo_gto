import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Card } from '@/core';
import { CardPicker } from './CardPicker';

function Demo({ max, onPick }: { max: number; onPick: (cards: Card[]) => void }) {
  const [selected, setSelected] = useState<Card[]>([]);
  return (
    <CardPicker
      selected={selected}
      disabled={['Qs']}
      max={max}
      onChange={(next) => {
        setSelected(next);
        onPick(next);
      }}
    />
  );
}

const button = (name: string) => screen.getByRole('button', { name });

describe('CardPicker', () => {
  it('shows the whole deck', () => {
    render(<Demo max={3} onPick={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(52);
  });

  it('selects up to max, ignores dead cards and deselects', async () => {
    const onPick = vi.fn();
    render(<Demo max={2} onPick={onPick} />);
    await userEvent.click(button('Queen of spades'));
    expect(onPick).not.toHaveBeenCalled();
    await userEvent.click(button('Ace of spades'));
    await userEvent.click(button('King of spades'));
    await userEvent.click(button('Two of clubs'));
    expect(onPick).toHaveBeenLastCalledWith(['As', 'Ks']);
    await userEvent.click(button('Ace of spades'));
    expect(onPick).toHaveBeenLastCalledWith(['Ks']);
  });

  it('replaces the pick when max is 1', async () => {
    const onPick = vi.fn();
    render(<Demo max={1} onPick={onPick} />);
    await userEvent.click(button('Ace of spades'));
    await userEvent.click(button('Two of clubs'));
    expect(onPick).toHaveBeenLastCalledWith(['2c']);
  });

  it('is navigable with the keyboard', async () => {
    const onPick = vi.fn();
    render(<Demo max={3} onPick={onPick} />);
    await userEvent.tab();
    expect(button('Ace of spades')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(button('King of hearts')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenLastCalledWith(['Kh']);
  });
});
