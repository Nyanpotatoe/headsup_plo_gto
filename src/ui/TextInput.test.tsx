import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TextInput } from './TextInput';

describe('TextInput', () => {
  it('types', async () => {
    const onChange = vi.fn();
    render(<TextInput aria-label="Search" onChange={(e) => onChange(e.target.value)} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Search' }), 'AK');
    expect(onChange).toHaveBeenLastCalledWith('AK');
  });
});
