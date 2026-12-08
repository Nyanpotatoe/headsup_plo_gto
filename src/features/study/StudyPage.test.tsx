import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHand } from '@/core';
import { SolutionProviderRoot, createFixtureProvider, createMockProvider } from '@/solutions';
import type { SolutionProvider } from '@/solutions';
import { StudyPage } from './StudyPage';
import { useStudyStore } from './useStudyStore';

const initialState = useStudyStore.getState();

/* jsdom has no layout, so the virtualized table would render no rows without a viewport size. */
beforeAll(() => {
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
});
afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  useStudyStore.setState(initialState, true);
  localStorage.clear();
});

const router = { search: '' };
function LocationProbe() {
  const { search } = useLocation();
  useEffect(() => {
    router.search = search;
  }, [search]);
  return null;
}

function renderStudy(query = '', provider: SolutionProvider = createFixtureProvider()) {
  const user = userEvent.setup();
  render(
    <SolutionProviderRoot provider={provider}>
      <MemoryRouter initialEntries={[`/study${query}`]}>
        <StudyPage />
        <LocationProbe />
      </MemoryRouter>
    </SolutionProviderRoot>,
  );
  return user;
}

const summary = () => screen.findByRole('region', { name: 'Strategy summary' });
const action = async (name: RegExp) => within(await summary()).findByRole('button', { name });
const handRows = () => screen.queryAllByRole('row', { name: /^Hand [2-9TJQKA]/ });

describe('StudyPage', () => {
  it('shows the actions of the root with their frequencies', async () => {
    renderStudy();
    expect(await action(/^Fold\s*\d/)).toBeInTheDocument();
    expect(await action(/^Call 0\.5/)).toBeInTheDocument();
    expect(await action(/^Raise Pot\s*\d/)).toBeInTheDocument();
    expect(screen.getByText('SB to act')).toBeInTheDocument();
    await waitFor(() => expect(handRows().length).toBeGreaterThan(5));
    expect(screen.getAllByRole('gridcell', { name: /^AKs,/ })).toHaveLength(1);
  });

  it('navigates on an action and back through a strip chip', async () => {
    const user = renderStudy();
    await user.click(await action(/^Raise Pot/));
    expect(await screen.findByText('BB to act')).toBeInTheDocument();
    expect(router.search).toBe('?path=r100');
    const history = screen.getByRole('navigation', { name: 'Action history' });
    await user.click(within(history).getByRole('button', { name: /SB Raise Pot/ }));
    expect(await screen.findByText('SB to act')).toBeInTheDocument();
    expect(router.search).not.toContain('path=');
  });

  it('offers a board after a call, and a result after a fold', async () => {
    const user = renderStudy('?path=r100.c');
    expect(await screen.findByRole('heading', { name: 'Deal the flop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Random' }));
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('shows the winner of a folded hand and goes back', async () => {
    const user = renderStudy('?path=r100.f');
    expect(await screen.findByText('SB wins: BB folded')).toBeInTheDocument();
    expect(screen.queryByRole('grid', { name: 'Hands' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('BB to act')).toBeInTheDocument();
  });

  it('recovers from a path that does not exist', async () => {
    const user = renderStudy('?path=zzz');
    await user.click(await screen.findByRole('button', { name: 'Back to root' }));
    expect(await screen.findByText('SB to act')).toBeInTheDocument();
  });

  it('shows the detail of a selected hand and moves with the arrows', async () => {
    const user = renderStudy();
    const row = await screen.findByRole('row', { name: 'Hand AsAhKsKh' });
    expect(screen.getByText(/^No hand selected/)).toBeInTheDocument();
    await user.click(row);
    const detail = screen.getByRole('region', { name: 'Selected hand' });
    expect(await within(detail).findByText('Raise Pot')).toBeInTheDocument();
    expect(within(detail).getByText('3.10')).toBeInTheDocument();
    expect(within(detail).getByText('-3.10')).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(row).toHaveAttribute('aria-selected', 'false'));
    expect(useStudyStore.getState().selected?.hand.join('')).not.toBe('AsAhKsKh');
  });

  it('keeps the selected hand while it is in range and drops it once it is not', async () => {
    const select = (cards: string) =>
      useStudyStore.setState({ selected: { hand: parseHand(cards), rowId: cards } });
    select('AsAhKsKh');
    const user = renderStudy('', createFixtureProvider());
    await user.click(await action(/^Raise Pot/));
    await screen.findByText('BB to act');
    expect(useStudyStore.getState().selected).not.toBeNull();
    // Not a hand the fixture holds, so it is not in anyone's range.
    select('2c3c4c5c');
    await waitFor(() => expect(useStudyStore.getState().selected).toBeNull());
  });

  it('filters the table by the matrix selection and clears level by level on Escape', async () => {
    const user = renderStudy('?cell=AKs&pattern=double-suited');
    await waitFor(() => expect(handRows().length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: /Remove filter Matrix: AKs/ })).toBeInTheDocument();
    const cell = screen.getByRole('gridcell', { name: /^AKs,/ });
    cell.focus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(router.search).toBe('?cell=AKs'));
    screen.getByRole('gridcell', { name: /^AKs,/ }).focus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(router.search).toBe(''));
  });

  it('selects a cell from the matrix and keeps it across navigation', async () => {
    const user = renderStudy();
    await user.click(await screen.findByRole('gridcell', { name: /^AKs,/ }));
    expect(router.search).toBe('?cell=AKs');
    await user.click(await action(/^Raise Pot/));
    expect(router.search).toContain('path=r100');
    expect(router.search).toContain('cell=AKs');
  });

  it('filters by category from the breakdown while still listing the others', async () => {
    const user = renderStudy();
    await user.click(await screen.findByRole('tab', { name: 'Categories' }));
    const types = await screen.findByRole('region', { name: 'Hand type' });
    for (const name of ['Double-suited', 'Single-suited', '3-suited', 'Rainbow', 'Monotone']) {
      expect(
        within(types).getByRole('button', { name: new RegExp(`^${name}`) }),
      ).toBeInTheDocument();
    }
    await user.click(within(types).getByRole('button', { name: /^Rainbow/ }));
    expect(screen.getByRole('button', { name: 'Remove filter Rainbow' })).toBeInTheDocument();
    expect(
      await within(await screen.findByRole('region', { name: 'Hand type' })).findByRole('button', {
        name: /^Double-suited/,
      }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Hands' }));
    await waitFor(() => expect(handRows().length).toBeLessThan(10));
  });

  it('switches the table columns with the view tabs and sorts', async () => {
    const user = renderStudy();
    await waitFor(() => expect(handRows().length).toBeGreaterThan(0));
    await user.click(screen.getByRole('tab', { name: 'EV' }));
    await user.click(screen.getByRole('button', { name: 'Sort by best-action EV' }));
    expect(handRows()[0]).toHaveAccessibleName('Hand AsAhKsKh');
    await user.click(screen.getByRole('button', { name: 'Sort by best-action EV' }));
    expect(handRows()[0]).not.toHaveAccessibleName('Hand AsAhKsKh');
    await user.click(screen.getByRole('tab', { name: 'Range' }));
    expect(screen.getAllByRole('img', { name: /^Reach/ }).length).toBeGreaterThan(0);
  });

  it('groups suit-equivalent combos on a real flop and expands them', async () => {
    // Filtered from the URL, so no unfiltered table is ever shown.
    const query = '?path=c.x.board:Ks7s2s&cell=AA&low=KQ';
    const user = renderStudy(query, createMockProvider());
    const expand = await screen.findAllByRole('button', { name: /^Expand / }, { timeout: 15000 });
    const before = screen.getAllByRole('row', { name: /^(Hand|Combo) / }).length;
    await user.click(expand[0] as HTMLElement);
    expect(screen.getAllByRole('row', { name: /^Combo / }).length).toBeGreaterThan(1);
    expect(screen.getAllByRole('row', { name: /^(Hand|Combo) / }).length).toBeGreaterThan(before);
  }, 30000);
});

describe('a hand linked from Practice', () => {
  it('is preselected, even where it is out of range, until play moves on', async () => {
    const user = renderStudy('?hand=KsKhAsAh', createFixtureProvider());
    const detail = await screen.findByRole('region', { name: 'Selected hand' });
    expect(await within(detail).findByRole('table')).toBeInTheDocument();
    expect(useStudyStore.getState().selected?.hand.join('')).toBe('AsAhKsKh');
    await user.click(await action(/^Raise Pot/));
    await screen.findByText('BB to act');
    expect(router.search).not.toContain('hand=');
  });

  it('ignores a hand that is not one', async () => {
    renderStudy('?hand=AsAs');
    await summary();
    expect(useStudyStore.getState().selected).toBeNull();
  });
});
