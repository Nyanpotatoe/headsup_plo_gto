import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from './SegmentedControl';

describe('SegmentedControl', () => {
  it('reports clicks and arrow keys', async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        aria-label="View"
        options={[
          { id: 'strategy', label: 'Strategy' },
          { id: 'ev', label: 'EV' },
        ]}
        value="strategy"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Strategy' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'EV' }));
    expect(onChange).toHaveBeenLastCalledWith('ev');
    screen.getByRole('radio', { name: 'Strategy' }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('ev');
  });
});
