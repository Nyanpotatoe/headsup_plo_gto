import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Gallery } from './Gallery';
import { sampleMatrixStats } from './gallerySample';

describe('Gallery', () => {
  it('renders the kit', () => {
    render(<Gallery />);
    expect(screen.getAllByRole('gridcell')).toHaveLength(169);
    expect(screen.getByRole('region', { name: 'Controls' })).toBeInTheDocument();
  });

  it('uses deterministic sample data', () => {
    expect(sampleMatrixStats('AKs')).toEqual(sampleMatrixStats('AKs'));
  });
});
