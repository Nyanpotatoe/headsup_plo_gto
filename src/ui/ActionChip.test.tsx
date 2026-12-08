import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActionChip } from './ActionChip';

describe('ActionChip', () => {
  it('is static without onClick', () => {
    render(<ActionChip label="Fold" color="var(--color-action-fold)" freq={0.123} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('12.3%')).toBeInTheDocument();
  });

  it('is a button with onClick', async () => {
    const onClick = vi.fn();
    render(<ActionChip label="Call" color="var(--color-action-passive)" onClick={onClick} />);
    await userEvent.click(screen.getByRole('button', { name: 'Call' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
