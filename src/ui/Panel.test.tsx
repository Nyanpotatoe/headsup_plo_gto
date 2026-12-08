import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Panel } from './Panel';

describe('Panel', () => {
  it('is a region named by its title, with actions and body', () => {
    render(
      <Panel title="Hands" actions={<button>Reset</button>}>
        body
      </Panel>,
    );
    expect(screen.getByRole('region', { name: 'Hands' })).toHaveTextContent('body');
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });
});
