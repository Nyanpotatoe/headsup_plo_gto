import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApproxContext } from '@/features/opponent';
import { createFixtureProvider } from '@/solutions';
import { rootNode } from '@/solutions/tree';
import { HandDetail } from './HandDetail';

describe('HandDetail on approximate results', () => {
  it('hides the single-hand EV columns', async () => {
    const [spot] = await createFixtureProvider().listSpots();
    if (!spot) throw new Error('no spot');
    const node = rootNode(spot);
    const n = node.actions.length;
    const strategy = {
      key: 'x',
      hand: ['As', 'Kd', 'Qh', 'Jc'],
      weight: 1,
      freqs: Array(n).fill(1 / n),
      evs: Array(n).fill(1),
    } as unknown as Parameters<typeof HandDetail>[0]['strategy'];
    const show = (approx: boolean) => (
      <ApproxContext.Provider value={approx}>
        <HandDetail
          node={node}
          hand={['As', 'Kd', 'Qh', 'Jc']}
          strategy={strategy}
          loading={false}
        />
      </ApproxContext.Provider>
    );
    const { rerender } = render(show(false));
    expect(screen.getByText('EV loss')).toBeInTheDocument();
    rerender(show(true));
    expect(screen.queryByText('EV loss')).toBeNull();
  });
});
