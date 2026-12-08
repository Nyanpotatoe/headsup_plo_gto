import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GradeBadge } from './GradeBadge';

describe('GradeBadge', () => {
  it('labels and colors the grade', () => {
    render(<GradeBadge grade="blunder" />);
    expect(screen.getByText('Blunder').getAttribute('style')).toContain(
      'var(--color-grade-blunder)',
    );
  });
});
