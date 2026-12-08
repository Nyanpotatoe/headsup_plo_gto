import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LowPairSelect } from './LowPairSelect';
import { TEST_ACTIONS, testStat } from './testActions';

const options = [testStat('KK', 6), testStat('QJ', 16)];

const open = () => userEvent.click(screen.getByRole('button', { name: 'Cards 3 and 4' }));

describe('LowPairSelect', () => {
  it('is disabled without options', () => {
    render(<LowPairSelect options={[]} actions={TEST_ACTIONS} value={null} onChange={() => {}} />);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('lists Any first, then each pair with bar and combos', async () => {
    render(
      <LowPairSelect options={options} actions={TEST_ACTIONS} value={null} onChange={() => {}} />,
    );
    await open();
    const rows = screen.getAllByRole('option');
    expect(rows.map((r) => r.textContent)).toEqual(['Any22.0', 'KK6.0', 'QJ16.0']);
    expect(rows[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('img')).toHaveLength(3);
  });

  it('picks by click, reports Any as null', async () => {
    const onChange = vi.fn();
    render(
      <LowPairSelect options={options} actions={TEST_ACTIONS} value="KK" onChange={onChange} />,
    );
    await open();
    await userEvent.click(screen.getByRole('option', { name: /QJ/ }));
    expect(onChange).toHaveBeenLastCalledWith('QJ');
    await open();
    await userEvent.click(screen.getByRole('option', { name: /Any/ }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('works from the keyboard and closes on Escape', async () => {
    const onChange = vi.fn();
    render(
      <LowPairSelect options={options} actions={TEST_ACTIONS} value={null} onChange={onChange} />,
    );
    await userEvent.tab();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('KK');
    expect(screen.getByRole('button')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
