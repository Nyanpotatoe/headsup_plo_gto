import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmptyState } from './EmptyState';
import { Kbd } from './Kbd';
import { Skeleton } from './Skeleton';
import { Spinner } from './Spinner';

describe('feedback primitives', () => {
  it('Spinner announces itself', () => {
    render(<Spinner label="Solving" />);
    expect(screen.getByRole('status', { name: 'Solving' })).toBeInTheDocument();
  });

  it('Skeleton is hidden from assistive tech', () => {
    const { container } = render(<Skeleton className="h-8" />);
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstChild).toHaveClass('h-8');
  });

  it('EmptyState shows title, description and action', () => {
    render(<EmptyState title="No hand" description="Pick a row" action={<button>Go</button>} />);
    expect(screen.getByText('No hand')).toBeInTheDocument();
    expect(screen.getByText('Pick a row')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });

  it('Kbd renders a kbd element', () => {
    const { container } = render(<Kbd>F</Kbd>);
    expect(container.querySelector('kbd')).toHaveTextContent('F');
  });
});
