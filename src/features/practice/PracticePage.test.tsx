import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SolutionProviderRoot, createFixtureProvider } from '@/solutions';
import type { SolutionProvider } from '@/solutions';
import { DEFAULT_CONFIG } from './drills';
import { actionForKey, hintsFor } from './hotkeys';
import { PracticePage } from './PracticePage';
import { createTreeProvider } from './testProvider';
import { VILLAIN_DELAY_MS } from './usePracticeControls';
import { usePracticeStore } from './usePracticeStore';

const renderPage = (provider: SolutionProvider = createFixtureProvider()) =>
  render(
    <SolutionProviderRoot provider={provider}>
      <MemoryRouter>
        <PracticePage />
      </MemoryRouter>
    </SolutionProviderRoot>,
  );

const actions = () => screen.findByRole('group', { name: 'Your actions' });

beforeEach(() => {
  usePracticeStore.getState().quit();
  usePracticeStore.getState().resetStats();
  // The fixture stops at the flop, so hands here end with the street.
  usePracticeStore
    .getState()
    .setConfig({ ...DEFAULT_CONFIG, seed: 3, autoAdvanceMs: 0, playTo: 'street' });
});
afterEach(() => vi.useRealTimers());

describe('PracticePage', () => {
  it('starts a drill and shows the table with its action buttons', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Practice' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Preflop: SB open/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Start drill' }));
    const group = await actions();
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Fold', 'Call 0.5', 'Raise Pot']);
    // The villain's cards stay hidden.
    const villain = screen.getByRole('group', { name: 'Villain seat' });
    expect(within(villain).getAllByRole('img', { name: 'Face-down card' })).toHaveLength(4);
  });

  it('acts and continues from the keyboard', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Start drill' }));
    await actions();

    await user.keyboard('r');
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Feedback' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'EV (bb)' })).toBeInTheDocument();

    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard(' ');
    expect(await screen.findByText('Villain is thinking…')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(VILLAIN_DELAY_MS));
    expect(await screen.findByRole('button', { name: 'Next hand' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hand summary' })).toBeInTheDocument();
    const villain = screen.getByRole('group', { name: 'Villain seat' });
    expect(within(villain).queryAllByRole('img', { name: 'Face-down card' })).toHaveLength(0);

    await user.keyboard('{Enter}');
    await actions();
    expect(usePracticeStore.getState().handNumber).toBe(2);
    await user.keyboard('1');
    expect(await screen.findByRole('button', { name: 'Next hand' })).toBeInTheDocument();
  });

  it('advances by itself after the chosen delay', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    usePracticeStore.getState().setConfig({ autoAdvanceMs: 500 });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Start drill' }));
    await actions();
    await user.keyboard('3');
    await act(() => vi.advanceTimersByTimeAsync(500));
    await act(() => vi.advanceTimersByTimeAsync(VILLAIN_DELAY_MS));
    expect(await screen.findByRole('button', { name: 'Next hand' })).toBeInTheDocument();
  });

  it('hides the strategy until the hand ends when asked to', async () => {
    usePracticeStore.getState().setConfig({ showStrategy: false });
    renderPage(createTreeProvider());
    await userEvent.click(screen.getByRole('button', { name: 'Start drill' }));
    await actions();
    await userEvent.keyboard('r');
    expect(
      await screen.findByText('The strategy is shown when the hand ends.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'EV (bb)' })).not.toBeInTheDocument();
  });

  it('offers a seat, play-to and animation setting for every drill', async () => {
    usePracticeStore.getState().setConfig(DEFAULT_CONFIG);
    renderPage(createTreeProvider());
    const group = (name: string) =>
      within(screen.getByRole('group', { name: 'Drill' })).getByRole('button', {
        name: new RegExp(name),
      });
    const seat = (label: string) =>
      userEvent.click(within(screen.getByLabelText('Hero seat')).getByText(label));
    for (const name of ['SB open', 'BB vs open', 'flop as BB', 'flop as SB', 'Full hand']) {
      await userEvent.click(group(name));
      await seat('Random');
    }
    expect(Object.values(usePracticeStore.getState().config.seats)).toEqual(
      Array(5).fill('random'),
    );
    await userEvent.click(group('SB open'));
    expect(screen.getByText('mixes in "Preflop: BB vs open", drawn every hand')).toBeVisible();
    await seat('BB');
    await userEvent.click(within(screen.getByLabelText('Animation')).getByText('Off'));
    expect(usePracticeStore.getState().config).toMatchObject({ playTo: 'hand', animation: 'off' });

    await userEvent.click(screen.getByRole('button', { name: 'Start drill' }));
    await actions();
    expect(screen.getByText('Preflop: BB vs open')).toBeInTheDocument();
  });

  it('links a decision to the same spot and hand in Study', async () => {
    renderPage(createTreeProvider());
    await userEvent.click(screen.getByRole('button', { name: 'Start drill' }));
    await actions();
    await userEvent.keyboard('r');
    const link = await screen.findByRole('link', { name: 'Open in Study' });
    const hero = usePracticeStore.getState().hand?.hero.join('');
    expect(link).toHaveAttribute('href', `/study?spot=hu-100&hand=${hero}`);
  });

  it('needs two clicks to reset the stats', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Start drill' }));
    await actions();
    await userEvent.keyboard('r');
    await screen.findByRole('button', { name: 'Continue' });
    await userEvent.click(screen.getByRole('button', { name: 'Reset stats' }));
    expect(usePracticeStore.getState().history.decisions).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reset' }));
    expect(usePracticeStore.getState().history.decisions).toHaveLength(0);
  });
});

describe('hotkeys', () => {
  const list = [
    { id: 'x', kind: 'check', amount: 0, label: 'Check' },
    { id: 'b33', kind: 'bet', amount: 2, label: 'Bet 33%' },
    { id: 'b100', kind: 'bet', amount: 6, label: 'Bet Pot' },
  ] as const;

  it('maps digits and letters onto the actions present', () => {
    expect(actionForKey('2', list)?.id).toBe('b33');
    expect(actionForKey('C', list)?.id).toBe('x');
    expect(actionForKey('r', list)?.id).toBe('b100');
    expect(actionForKey('f', list)).toBeNull();
    expect(actionForKey('9', list)).toBeNull();
    expect(hintsFor(list[2], list)).toEqual(['3', 'R']);
  });
});
