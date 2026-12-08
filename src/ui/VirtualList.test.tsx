import { render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { VirtualList } from './VirtualList';

const items = Array.from({ length: 1000 }, (_, i) => `row ${i}`);

describe('VirtualList', () => {
  // jsdom has no layout; give elements a size so the virtualizer has a window to fill.
  beforeAll(() => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(320);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
  });
  afterAll(() => vi.restoreAllMocks());

  it('renders only a window of rows, below a sticky header', () => {
    render(
      <VirtualList
        items={items}
        rowHeight={32}
        header="Hand"
        renderRow={(item) => <p>{item}</p>}
      />,
    );
    expect(screen.getByText('Hand')).toBeInTheDocument();
    expect(screen.getByText('row 0')).toBeInTheDocument();
    expect(screen.queryByText('row 500')).not.toBeInTheDocument();
  });
});
