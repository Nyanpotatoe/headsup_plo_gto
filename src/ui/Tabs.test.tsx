import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Tabs } from './Tabs';

function Demo() {
  const [value, setValue] = useState('hands');
  return (
    <Tabs
      tabs={[
        { id: 'hands', label: 'Hands' },
        { id: 'cats', label: 'Categories' },
      ]}
      value={value}
      onChange={setValue}
    />
  );
}

describe('Tabs', () => {
  it('selects by click and arrow keys', async () => {
    render(<Demo />);
    const cats = screen.getByRole('tab', { name: 'Categories' });
    await userEvent.click(cats);
    expect(cats).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowRight}');
    const hands = screen.getByRole('tab', { name: 'Hands' });
    expect(hands).toHaveAttribute('aria-selected', 'true');
    expect(hands).toHaveFocus();
  });
});
