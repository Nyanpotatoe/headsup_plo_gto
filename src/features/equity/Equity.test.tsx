import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { parseHand } from '@/core';
import { EngineContext } from '@/engine/context';
import {
  HAND_CATEGORIES,
  engineUnavailable,
  type Analysis,
  type AnalyzeRequest,
  type EngineClient,
  type RunoutFeatures,
} from '@/engine/types';
import { SolutionProviderRoot, createFixtureProvider } from '@/solutions';
import { COMBO_COUNT } from '@/solutions/combos';
import { StudyPage } from '@/features/study';
import { EquityPage } from './EquityPage';
import { parseEquityQuery, formatEquityQuery } from './urlState';
import { useStudyStore } from '@/features/study';

const features: RunoutFeatures = {
  runouts: 990,
  eqNow: 0.61,
  eqDeciles: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
  eqVariance: 0.045,
  pNuts: 0.12,
  pCat: HAND_CATEGORIES.map((_, i) => (i === 1 || i === 4 ? 0.3 : 0)),
  eqGivenCat: HAND_CATEGORIES.map((_, i) => (i === 1 || i === 4 ? 0.55 : null)),
  pNutsByCat: HAND_CATEGORIES.map(() => 0.01),
  curStrengthPct: 0.77,
  nOutsNut: 3,
  nOutsStrong: 9,
  blockerDeltaEq: -0.013,
};

function fakeClient(analyze: EngineClient['analyze']): EngineClient {
  return {
    available: true,
    info: vi.fn(),
    preflop: vi.fn().mockResolvedValue({
      classId: 1,
      multiplicity: 1,
      eqRandom: 0.65,
      tiers: [0.5, 0.52, 0.54, 0.56, 0.58, 0.6],
      pNuts: 0.2,
      pNutsByCat: [0.1, 0.05, 0.03, 0.02],
    }),
    analyze,
    topRange: vi.fn().mockResolvedValue(new Float32Array(COMBO_COUNT).fill(0.5)),
    decide: vi.fn(),
  };
}

const postflop: Analysis = { kind: 'postflop', features };

function renderEquity(query: string, client: EngineClient) {
  return render(
    <EngineContext.Provider value={client}>
      <SolutionProviderRoot provider={createFixtureProvider()}>
        <MemoryRouter initialEntries={[`/equity${query}`]}>
          <EquityPage />
        </MemoryRouter>
      </SolutionProviderRoot>
    </EngineContext.Provider>,
  );
}

describe('equity url state', () => {
  it('round-trips and ignores bad input', () => {
    const hand = parseHand('AsKhQdJc');
    const q = {
      hand,
      board: ['Ks', '7d', '2c'] as const,
      opponent: { kind: 'top', pct: 30 } as const,
    };
    const parsed = parseEquityQuery(formatEquityQuery({ ...q, board: [...q.board] }));
    expect(parsed.board).toEqual(['Ks', '7d', '2c']);
    expect(parsed.opponent).toEqual({ kind: 'top', pct: 30 });
    expect(parseEquityQuery('?hand=zz&board=As&opp=top:1').opponent).toEqual({
      kind: 'top',
      pct: 5,
    });
    expect(parseEquityQuery('?hand=AsKhQdJc&board=AsKs7d').board).toEqual([]);
  });
});

describe('EquityPage', () => {
  it('shows the unavailable state without calling the engine', () => {
    renderEquity('?hand=AsKhQdJc', engineUnavailable);
    expect(
      screen.getByText('Engine numbers are available in the desktop app.'),
    ).toBeInTheDocument();
  });

  it('builds the request from the URL and shows every runout field', async () => {
    const analyze = vi.fn<(r: AnalyzeRequest) => Promise<Analysis>>().mockResolvedValue(postflop);
    renderEquity('?hand=AsKhQdJc&board=Ks7d2c&opp=top:30', fakeClient(analyze));
    await screen.findByText('Equity now');
    const request = analyze.mock.calls[0]?.[0] as AnalyzeRequest;
    expect(request.hero).toEqual(['As', 'Kh', 'Qd', 'Jc']);
    expect(request.board).toEqual(['Ks', '7d', '2c']);
    expect(request.opponent[0]).toBeCloseTo(0.5);
    for (const text of [
      '61.0%', // eqNow
      '12.0%', // pNuts
      '-1.3 pts', // blocker
      '77.0%', // strength
      '3', // nut outs
      '9', // strong outs
      'Nut outs',
      'Strong outs',
      /Variance 0\.045/,
      /Over 990 runouts/,
      'Pair',
      'Straight',
    ])
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('img', { name: /10th percentile 10\.0%.*90th percentile 90\.0%/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Flush')).not.toBeInTheDocument();
  });

  it('shows preflop table stats', async () => {
    const analyze = vi.fn().mockResolvedValue({ kind: 'preflop', eqNow: 0.55, boards: 100 });
    renderEquity('?hand=AsKhQdJc', fakeClient(analyze));
    expect(await screen.findByText('55.0%')).toBeInTheDocument();
    expect(await screen.findByText('Vs random hand')).toBeInTheDocument();
    expect(screen.getByText('Nut flush')).toBeInTheDocument();
  });

  it('shows loading, then an error with retry', async () => {
    const analyze = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(postflop);
    renderEquity('?hand=AsKhQdJc&board=Ks7d2c', fakeClient(analyze));
    expect(screen.getByRole('status', { name: 'Loading analysis' })).toBeInTheDocument();
    expect(await screen.findByText('boom')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Equity now')).toBeInTheDocument();
  });

  it('ignores a stale response', async () => {
    const resolvers: ((a: Analysis) => void)[] = [];
    const analyze = vi.fn(() => new Promise<Analysis>((r) => resolvers.push(r)));
    renderEquity('?hand=AsKhQdJc&board=Ks7d2c&opp=top:30', fakeClient(analyze));
    await waitFor(() => expect(analyze).toHaveBeenCalledTimes(1));
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: '35' } });
    await waitFor(() => expect(analyze).toHaveBeenCalledTimes(2));
    await act(async () => {
      resolvers[1]?.({ kind: 'postflop', features: { ...features, eqNow: 0.71 } });
    });
    await act(async () => {
      resolvers[0]?.({ kind: 'postflop', features: { ...features, eqNow: 0.33 } });
    });
    expect(await screen.findByText('71.0%')).toBeInTheDocument();
    expect(screen.queryByText('33.0%')).not.toBeInTheDocument();
  });
});

describe('Study Engine tab', () => {
  it('requests the selected hand against the opponent range at the node', async () => {
    const analyze = vi.fn<(r: AnalyzeRequest) => Promise<Analysis>>().mockResolvedValue({
      kind: 'preflop',
      eqNow: 0.5,
      boards: 1,
    });
    useStudyStore.setState({
      panel: 'engine',
      selected: { hand: parseHand('AsAhKsKh'), rowId: '' },
    });
    render(
      <EngineContext.Provider value={fakeClient(analyze)}>
        <SolutionProviderRoot provider={createFixtureProvider()}>
          <MemoryRouter initialEntries={['/study']}>
            <StudyPage />
          </MemoryRouter>
        </SolutionProviderRoot>
      </EngineContext.Provider>,
    );
    await waitFor(() => expect(analyze).toHaveBeenCalled());
    const request = analyze.mock.calls[0]?.[0] as AnalyzeRequest;
    expect(request.hero).toEqual(['As', 'Ah', 'Ks', 'Kh']);
    expect(request.board).toEqual([]);
    expect(request.opponent).toHaveLength(COMBO_COUNT);
    expect(request.opponent.some((w) => w > 0)).toBe(true);
    expect(screen.getByRole('link', { name: 'Open in Equity' })).toHaveAttribute(
      'href',
      expect.stringContaining('hand=AsAhKsKh&opp=study&spot='),
    );
  });

  it('shows the unavailable state in the browser build', async () => {
    useStudyStore.setState({
      panel: 'engine',
      selected: { hand: parseHand('AsAhKsKh'), rowId: '' },
    });
    render(
      <SolutionProviderRoot provider={createFixtureProvider()}>
        <MemoryRouter initialEntries={['/study']}>
          <StudyPage />
        </MemoryRouter>
      </SolutionProviderRoot>,
    );
    expect(
      await screen.findByText('Engine numbers are available in the desktop app.'),
    ).toBeInTheDocument();
  });
});
