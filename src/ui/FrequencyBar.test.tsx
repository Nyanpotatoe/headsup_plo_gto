import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrequencyBar } from './FrequencyBar';

const segments = [
  { label: 'Fold', value: 0.25, color: 'var(--color-action-fold)' },
  { label: 'Call', value: 0.75, color: 'var(--color-action-passive)' },
  { label: 'Raise', value: 0, color: 'var(--color-action-agg-1)' },
];

describe('FrequencyBar', () => {
  afterEach(() => vi.useRealTimers());

  it('sizes segments by value and skips empty ones', () => {
    const { container } = render(<FrequencyBar segments={segments} height={20} />);
    const drawn = container.querySelectorAll<HTMLElement>('[data-segment]');
    expect([...drawn].map((s) => s.style.width)).toEqual(['25%', '75%']);
    expect(screen.getByRole('img', { name: 'Fold 25.0%, Call 75.0%, Raise 0%' })).toHaveStyle({
      height: '20px',
    });
  });

  it('lists every segment in the tooltip', () => {
    vi.useFakeTimers();
    render(<FrequencyBar segments={segments} />);
    fireEvent.mouseEnter(screen.getByRole('img').parentElement as HTMLElement);
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Raise');
    expect(screen.getByRole('tooltip')).toHaveTextContent('75.0%');
  });
});
