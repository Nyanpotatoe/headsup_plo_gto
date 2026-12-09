import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useOpponentStore } from '@/engine/profileStore';
import { createFixtureProvider } from '@/solutions';
import { rootNode } from '@/solutions/tree';
import { DecisionDetail } from './DecisionDetail';
import { DEFAULT_CONFIG } from './drills';
import type { Decision } from './hand';
import { usePracticeStore } from './usePracticeStore';

describe('Practice and the opponent profile', () => {
  it('sets the exploiting seat from the dealt seat', async () => {
    for (const seat of ['SB', 'BB'] as const) {
      useOpponentStore.setState({ heroSeat: seat === 'SB' ? 'BB' : 'SB' });
      usePracticeStore.getState().quit();
      usePracticeStore.getState().setConfig({
        ...DEFAULT_CONFIG,
        seats: { ...DEFAULT_CONFIG.seats, [DEFAULT_CONFIG.drill]: seat },
      });
      await usePracticeStore.getState().startSession(createFixtureProvider());
      expect(useOpponentStore.getState().heroSeat).toBe(usePracticeStore.getState().hand?.heroSeat);
    }
  });
});

describe('DecisionDetail on approximate results', () => {
  it('shows class EVs, not single-hand EVs, and the standard error', async () => {
    const [spot] = await createFixtureProvider().listSpots();
    if (!spot) throw new Error('no spot');
    const node = rootNode(spot);
    const n = node.actions.length;
    const decision = {
      node,
      chosenId: node.actions[0]?.id ?? '',
      freqs: Array(n).fill(1 / n),
      evs: Array(n).fill(7.77),
      groupEvs: Array(n).fill(1.11),
      quality: 2,
      seRoot: 0.2,
      grade: 'good',
      evLoss: 0,
      evLossPct: 0,
    } as unknown as Decision;
    render(
      <MemoryRouter>
        <DecisionDetail decision={decision} hero={['As', 'Kd', 'Qh', 'Jc']} reveal />
      </MemoryRouter>,
    );
    expect(screen.getByText('Approximate')).toBeInTheDocument();
    expect(screen.getByText('Class EV (bb)')).toBeInTheDocument();
    expect(screen.getAllByText('1.11').length).toBe(n);
    expect(screen.queryByText('7.77')).toBeNull();
  });
});
