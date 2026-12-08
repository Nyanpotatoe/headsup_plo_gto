import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { SolutionProviderRoot, createFixtureProvider } from '@/solutions';
import { AppRoutes } from './App';

const renderAt = (path: string) =>
  render(
    <SolutionProviderRoot provider={createFixtureProvider()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </SolutionProviderRoot>,
  );

describe('routes', () => {
  it('redirects the root to Study and navigates to Practice', async () => {
    renderAt('/');
    expect(screen.getByRole('heading', { name: 'Study' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Practice' }));
    expect(screen.getByRole('heading', { name: 'Practice' })).toBeInTheDocument();
  });

  it('opens Practice directly', () => {
    renderAt('/practice');
    expect(screen.getByRole('heading', { name: 'Practice' })).toBeInTheDocument();
  });
});
