import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Stat } from './Stat';

describe('Stat', () => {
  it('colors the value by delta sign', () => {
    render(
      <>
        <Stat label="Up" value="1.20" delta={1} />
        <Stat label="Down" value="-1.20" delta={-1} />
        <Stat label="Pot" value="6.00" />
      </>,
    );
    expect(screen.getByText('1.20')).toHaveClass('text-positive');
    expect(screen.getByText('-1.20')).toHaveClass('text-negative');
    expect(screen.getByText('6.00')).not.toHaveClass('text-positive', 'text-negative');
  });
});
