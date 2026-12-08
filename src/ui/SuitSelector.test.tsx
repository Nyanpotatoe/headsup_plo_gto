import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_SELECTION, type MatrixSelection } from '@/core';
import { SuitSelector, type SuitSelectorProps } from './SuitSelector';

function setup(patch: Partial<MatrixSelection> = {}, props: Partial<SuitSelectorProps> = {}) {
  const onChange = vi.fn();
  render(<SuitSelector {...props} value={{ ...EMPTY_SELECTION, ...patch }} onChange={onChange} />);
  return onChange;
}

const button = (name: string) => screen.getByRole('button', { name });
const option = (name: string) => screen.getByRole('option', { name });

describe('SuitSelector', () => {
  it('sets the suit of one position and keeps the pattern', async () => {
    const onChange = setup({ pattern: 'double-suited' });
    await userEvent.click(button('Card 3 suit'));
    await userEvent.click(option('hearts'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ suits: [null, null, 'h', null], pattern: 'double-suited' }),
    );
  });

  it('selects a whole pattern, replacing per-position suits', async () => {
    const onChange = setup({ suits: ['s', null, null, null] });
    expect(button('Any suits')).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button('Double-suited'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ suits: [null, null, null, null], pattern: 'double-suited' }),
    );
  });

  it('shows the active pattern and clears everything with Any', async () => {
    const onChange = setup({ pattern: 'rainbow', suits: ['s', null, null, null] });
    expect(button('Rainbow')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button('Any suits'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ suits: [null, null, null, null], pattern: null }),
    );
  });

  it('disables what the cell and disabledOptions rule out', async () => {
    const onChange = setup(
      { cell: 'AKs', suits: ['s', null, null, null] },
      { disabledOptions: [[], [], ['c'], []] },
    );
    expect(button('Rainbow')).toBeDisabled();
    await userEvent.click(button('Card 2 suit'));
    expect(option('hearts')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(option('hearts'));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(button('Card 3 suit'));
    expect(option('clubs')).toHaveAttribute('aria-disabled', 'true');
  });

  it('respects the merged halves', async () => {
    setup({ cell: 'AKs', merged: true, suits: ['s', null, null, null] });
    expect(button('Rainbow')).toBeEnabled();
    await userEvent.click(button('Card 2 suit'));
    expect(option('hearts')).not.toHaveAttribute('aria-disabled');
  });

  it('says so when the selection matches nothing', () => {
    setup({ cell: 'AKo', pattern: 'monotone' });
    expect(screen.getByRole('status')).toHaveTextContent('No hand matches');
    expect(button('Any suits')).toBeEnabled();
  });
});
