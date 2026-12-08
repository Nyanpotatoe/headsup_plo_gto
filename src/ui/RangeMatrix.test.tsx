import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatrixCell } from '@/core';
import { RangeMatrix, type RangeMatrixProps } from './RangeMatrix';
import { TEST_ACTIONS, testStat, testStats } from './testActions';

const stats = testStats([testStat('AKs', 30, [0.2, 0.3, 0.5]), testStat('AKo', 90, [1, 0, 0])]);

function Demo(props: Partial<RangeMatrixProps>) {
  const [cell, setCell] = useState<MatrixCell | null>(null);
  return (
    <RangeMatrix
      stats={stats}
      actions={TEST_ACTIONS}
      {...props}
      selectedCell={cell}
      onSelectCell={(next) => {
        setCell(next);
        props.onSelectCell?.(next);
      }}
    />
  );
}

const cell = (label: string) => screen.getByRole('gridcell', { name: new RegExp(`^${label},`) });
const fill = (label: string) => cell(label).querySelector<HTMLElement>('[data-fill]');

describe('RangeMatrix', () => {
  afterEach(() => vi.useRealTimers());

  it('renders 169 cells with AA top left and suited above the diagonal', () => {
    render(<Demo />);
    const cells = screen.getAllByRole('gridcell');
    expect(cells).toHaveLength(169);
    expect([cells[0], cells[1], cells[13], cells[14]].map((c) => c?.textContent)).toEqual([
      'AA',
      'AKs',
      'AKo',
      'KK',
    ]);
  });

  it('fills cells by action frequency and dims empty ones', () => {
    render(<Demo />);
    const widths = [...(fill('AKs')?.children ?? [])].map((c) => (c as HTMLElement).style.width);
    expect(widths).toEqual(['20%', '30%', '50%']);
    expect(fill('AKs')?.style.height).toBe('100%');
    expect(fill('AA')).toBeNull();
    expect(screen.getByText('AA')).toHaveClass('text-text-muted');
  });

  it('scales fill height in proportional mode', () => {
    render(<Demo proportional />);
    expect(fill('AKo')?.style.height).toBe('100%');
    expect(parseFloat(fill('AKs')?.style.height ?? '')).toBeCloseTo(100 / 3);
  });

  it('merges suited and offsuit into both triangles', () => {
    render(<Demo mergeSuits />);
    const merged = screen.getAllByRole('gridcell', { name: 'AK, 120.0 combos' });
    expect(merged).toHaveLength(2);
  });

  it('highlights both triangles when merged and clears from either', async () => {
    const onSelect = vi.fn();
    render(<Demo mergeSuits onSelectCell={onSelect} />);
    const [upper, lower] = screen.getAllByRole('gridcell', { name: /^AK,/ });
    await userEvent.click(upper as HTMLElement);
    expect(onSelect).toHaveBeenLastCalledWith('AKs');
    expect(upper).toHaveAttribute('aria-selected', 'true');
    expect(lower).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(lower as HTMLElement);
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('shades by combos in range mode', () => {
    render(<Demo mode="range" />);
    const shade = (label: string) => fill(label)?.querySelector<HTMLElement>('[data-shade]');
    expect(shade('AKo')?.style.backgroundColor).toBe('var(--color-accent)');
    expect(Number(shade('AKo')?.style.opacity)).toBeCloseTo(0.9);
    expect(Number(shade('AKs')?.style.opacity)).toBeCloseTo(0.12 + 0.78 / 3);
    expect(fill('AA')).toBeNull();
  });

  it('shades by signed EV in EV mode', () => {
    const evStats = testStats([
      { ...testStat('AKs', 10), ev: 2 },
      { ...testStat('AKo', 10), ev: -1 },
    ]);
    render(<Demo mode="ev" stats={evStats} />);
    const shade = (label: string) => fill(label)?.querySelector<HTMLElement>('[data-shade]');
    expect(shade('AKs')?.style.backgroundColor).toBe('var(--color-positive)');
    expect(shade('AKo')?.style.backgroundColor).toBe('var(--color-negative)');
    expect(Number(shade('AKo')?.style.opacity)).toBeCloseTo(0.51);
  });

  it('selects on click and clears on second click or Escape', async () => {
    const onSelect = vi.fn();
    render(<Demo onSelectCell={onSelect} />);
    await userEvent.click(cell('AKs'));
    expect(cell('AKs')).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(cell('AKs'));
    expect(onSelect).toHaveBeenLastCalledWith(null);
    await userEvent.click(cell('AKo'));
    await userEvent.keyboard('{Escape}');
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(cell('AKo')).toHaveAttribute('aria-selected', 'false');
  });

  it('moves with arrow keys and selects with Enter', async () => {
    const onSelect = vi.fn();
    render(<Demo onSelectCell={onSelect} />);
    await userEvent.tab();
    expect(cell('AA')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(cell('KK')).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}{Enter}');
    expect(onSelect).toHaveBeenLastCalledWith('AKo');
  });

  it('shows combos, share, frequencies and EV in a tooltip', () => {
    vi.useFakeTimers();
    render(<Demo />);
    fireEvent.mouseOver(cell('AKs'));
    act(() => vi.advanceTimersByTime(300));
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('30.0 combos, 25.0% of range');
    expect(tooltip).toHaveTextContent('Raise Pot50.0%');
    expect(tooltip).toHaveTextContent('EV 1.50 bb');
  });
});
