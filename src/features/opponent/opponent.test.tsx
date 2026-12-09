import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { EngineContext } from '@/engine/context';
import { isCustomised, useOpponentStore } from '@/engine/profileStore';
import { PRESET_PROFILES, engineUnavailable } from '@/engine/types';
import type { EngineClient } from '@/engine/types';
import { ApproxBadge, SolveProgress, isApproximate } from './approx';
import { ExploitSeatToggle, OpponentSelector } from './OpponentSelector';

const desktop: EngineClient = { ...engineUnavailable, available: true };
const withEngine = (client: EngineClient, ui: React.ReactNode) =>
  render(<EngineContext.Provider value={client}>{ui}</EngineContext.Provider>);

beforeEach(() => {
  useOpponentStore.setState({ profile: PRESET_PROFILES.tag, heroSeat: 'BB' });
  localStorage.clear();
});

describe('opponent store', () => {
  it('clamps, flags customised and resets to the preset', () => {
    const s = useOpponentStore.getState();
    expect(isCustomised(s.profile)).toBe(false);
    s.setParam('preOpen', 5);
    expect(useOpponentStore.getState().profile.params.preOpen).toBe(1);
    expect(isCustomised(useOpponentStore.getState().profile)).toBe(true);
    useOpponentStore.getState().resetToPreset();
    expect(isCustomised(useOpponentStore.getState().profile)).toBe(false);
  });

  it('persists under hupl:opponent:v1', () => {
    useOpponentStore.getState().setHeroSeat('SB');
    expect(localStorage.getItem('hupl:opponent:v1')).toContain('"heroSeat":"SB"');
  });
});

describe('OpponentSelector', () => {
  it('is disabled outside the desktop app', () => {
    withEngine(engineUnavailable, <OpponentSelector />);
    expect(screen.getByLabelText('Opponent archetype')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit opponent' })).toBeDisabled();
  });

  it('switches archetype and shows the Customised badge after a slider change', async () => {
    withEngine(desktop, <OpponentSelector />);
    await userEvent.selectOptions(screen.getByLabelText('Opponent archetype'), 'nit');
    expect(useOpponentStore.getState().profile.archetype).toBe('nit');
    expect(screen.queryByText('Customised')).toBeNull();
    useOpponentStore.getState().setParam('preOpen', 0.9);
    expect(await screen.findByText('Customised')).toBeInTheDocument();
  });

  it('opens the editor with labelled sliders and resets to the preset', async () => {
    withEngine(desktop, <OpponentSelector />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit opponent' }));
    expect(screen.getByText(/assumptions/)).toBeInTheDocument();
    const slider = screen.getByRole('slider', { name: /SB raises first in/ });
    expect(slider).toBeInTheDocument();
    useOpponentStore.getState().setParam('preOpen', 0.1);
    await userEvent.click(screen.getByRole('button', { name: 'Reset to preset' }));
    expect(isCustomised(useOpponentStore.getState().profile)).toBe(false);
  });
});

describe('ExploitSeatToggle', () => {
  it('sets the seat on desktop only', async () => {
    const { unmount } = withEngine(engineUnavailable, <ExploitSeatToggle />);
    await userEvent.click(screen.getByRole('radio', { name: 'SB' }));
    expect(useOpponentStore.getState().heroSeat).toBe('BB');
    unmount();
    withEngine(desktop, <ExploitSeatToggle />);
    await userEvent.click(screen.getByRole('radio', { name: 'SB' }));
    expect(useOpponentStore.getState().heroSeat).toBe('SB');
  });
});

describe('approximate display', () => {
  it('treats absent or 0 quality as exact', () => {
    expect(isApproximate({})).toBe(false);
    expect(isApproximate({ quality: 0 })).toBe(false);
    expect(isApproximate({ quality: 2 })).toBe(true);
  });

  it('labels approximate results with the standard error', () => {
    const { container, rerender } = render(<ApproxBadge quality={1} seRoot={0.123} />);
    expect(screen.getByText('Approximate')).toBeInTheDocument();
    expect(screen.getByText('±0.12 bb')).toBeInTheDocument();
    rerender(<ApproxBadge quality={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows progress only while a solve runs', () => {
    const { rerender } = render(<SolveProgress progress={0.4} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    rerender(<SolveProgress progress={1} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
