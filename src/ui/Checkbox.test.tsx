import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox';

describe('Checkbox', () => {
  it('reports the new state', async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Show strategy" checked onChange={onChange} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show strategy' }));
    expect(onChange).toHaveBeenCalledWith(false);
  });
});
