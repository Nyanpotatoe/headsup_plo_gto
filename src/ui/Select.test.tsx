import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Select } from './Select';

describe('Select', () => {
  it('behaves like a native select', async () => {
    const onChange = vi.fn();
    render(
      <Select aria-label="Spot" onChange={(e) => onChange(e.target.value)}>
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>,
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Spot' }), 'b');
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
