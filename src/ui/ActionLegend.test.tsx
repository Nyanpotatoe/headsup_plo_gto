import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActionLegend } from './ActionLegend';
import { TEST_ACTIONS } from './testActions';

describe('ActionLegend', () => {
  it('shows a chip per action with its frequency and reports selection', async () => {
    const onSelect = vi.fn();
    render(<ActionLegend actions={TEST_ACTIONS} freqs={[0.1, 0.2, 0.7]} onSelect={onSelect} />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
    const raise = screen.getByRole('button', { name: /Raise Pot/ });
    expect(raise).toHaveTextContent('70.0%');
    await userEvent.click(raise);
    expect(onSelect).toHaveBeenCalledWith(TEST_ACTIONS[2]);
  });
});
