/* The table's motion markup, and that input keeps working while things move. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SolutionProviderRoot } from '@/solutions';
import { DEFAULT_CONFIG } from './drills';
import { PracticePage } from './PracticePage';
import { createTreeProvider } from './testProvider';
import { VILLAIN_DELAY_MS } from './usePracticeControls';
import { usePracticeStore } from './usePracticeStore';

const practice = () => usePracticeStore.getState();
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = async (key: string) => {
  fireEvent.keyDown(window, { key });
  await tick();
};

/** The villain only ever checks or calls, so the line is the hero's to choose. */
const passive = () =>
  createTreeProvider({
    freqs: (node) => node.actions.map((a) => (a.kind === 'check' || a.kind === 'call' ? 1 : 0)),
  });

async function start(config: Partial<typeof DEFAULT_CONFIG> = {}) {
  practice().setConfig({ ...DEFAULT_CONFIG, seed: 5, autoAdvanceMs: 500, ...config });
  const view = render(
    <SolutionProviderRoot provider={passive()}>
      <MemoryRouter>
        <PracticePage />
      </MemoryRouter>
    </SolutionProviderRoot>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start drill' }));
  await tick();
  return view;
}

const spot = (player: 'SB' | 'BB') => screen.getByTestId(`bet-spot-${player}`);

beforeEach(() => {
  vi.useFakeTimers();
  practice().quit();
  practice().resetStats();
});
afterEach(() => vi.useRealTimers());

describe('table motion', () => {
  it('slides bets out, gathers them into the pot and deals the flop', async () => {
    const { container } = await start();
    expect(container.querySelector('[data-motion="normal"]')).not.toBeNull();
    expect(spot('SB').querySelector('.motion-chip')).toHaveTextContent('0.50');
    expect(screen.getByRole('group', { name: 'Hero seat' })).toHaveAttribute('data-to-act');

    await press('c');
    expect(spot('SB').querySelector('.motion-chip')).toHaveTextContent('1.00');
    await tick(500);
    await tick(VILLAIN_DELAY_MS);
    // The big blind checked: both blinds go in, and the flop arrives.
    expect(spot('SB').querySelector('.motion-sweep')).toHaveTextContent('1.00');
    expect(spot('BB').querySelector('.motion-sweep')).toHaveTextContent('1.00');
    const board = screen.getByRole('group', { name: 'Board' });
    expect(board.querySelectorAll('.motion-flip')).toHaveLength(3);
  });

  it('greys out folded cards and pushes the pot to the winner', async () => {
    await start();
    await press('f');
    expect(practice().phase).toBe('handOver');
    const hero = screen.getByRole('group', { name: 'Hero seat' });
    expect(hero.querySelector('[data-folded]')).not.toBeNull();
    expect(spot('BB').querySelector('.motion-award')).toHaveTextContent('Wins 1.50');
    expect(within(spot('SB')).queryByText(/Wins/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Result')).toHaveTextContent('You fold. Villain wins 1.50bb');
  });

  it('marks the table with the chosen speed', async () => {
    const { container } = await start({ animation: 'off' });
    expect(container.querySelector('[data-motion="off"]')).not.toBeNull();
  });

  it('takes each decision exactly once however fast the keys come', async () => {
    await start({ autoAdvanceMs: 0 });
    // Preflop call, then checks to showdown, hammering the keys without waiting for anything.
    for (let i = 0; i < 60 && practice().phase !== 'handOver'; i++) {
      const { phase } = practice();
      if (phase === 'villainTurn') await tick(VILLAIN_DELAY_MS);
      else {
        fireEvent.keyDown(window, { key: phase === 'feedback' ? ' ' : 'c' });
        fireEvent.keyDown(window, { key: phase === 'feedback' ? ' ' : 'c' });
        fireEvent.keyDown(window, { key: 'c', repeat: true });
        await tick();
      }
    }
    expect(practice().hand?.node.terminal).toEqual({ kind: 'showdown' });
    expect(practice().hand?.decisions.map((d) => d.node.street)).toEqual([
      'preflop',
      'flop',
      'turn',
      'river',
    ]);
    expect(practice().history).toMatchObject({ hands: 1 });
    expect(practice().history.decisions).toHaveLength(4);
    expect(screen.getByLabelText('Result')).toHaveTextContent(/^Showdown: /);
  });

  it('does not advance twice when a key press and the timer coincide', async () => {
    await start();
    await press('c');
    expect(practice().phase).toBe('feedback');
    await tick(499);
    await press(' ');
    expect(practice().phase).toBe('villainTurn');
    await tick(10);
    expect(practice().phase).toBe('villainTurn');
    expect(practice().hand?.node.path).toEqual(['c']);
  });
});
