import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';

describe('AppShell', () => {
  it('shows the name, marks the active tab and fills the right slot', () => {
    render(
      <MemoryRouter initialEntries={['/practice']}>
        <Routes>
          <Route element={<AppShell right={<button>Slot</button>} />}>
            <Route path="practice" element={<p>page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('HU PLO Lab')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Practice' })).toHaveClass('border-accent');
    expect(screen.getByRole('link', { name: 'Study' })).not.toHaveClass('border-accent');
    expect(screen.getByRole('button', { name: 'Slot' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('page');
  });
});
