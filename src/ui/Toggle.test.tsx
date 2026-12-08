import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Toggle } from './Toggle';

describe('Toggle', () => {
  it('flips', async () => {
    const onChange = vi.fn();
    render(<Toggle label="Merge" checked={false} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Merge' });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
