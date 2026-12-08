import clsx from 'clsx';
import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';

const TABS = [
  { to: '/study', label: 'Study' },
  { to: '/practice', label: 'Practice' },
  { to: '/equity', label: 'Equity' },
] as const;

export interface AppShellProps {
  /** Content of the reserved slot at the right of the top bar. */
  right?: ReactNode;
}

export function AppShell({ right }: AppShellProps) {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex h-11 shrink-0 items-center gap-6 border-b border-border bg-surface px-3">
        <span className="text-base font-semibold">HU PLO Lab</span>
        <nav aria-label="Main" className="flex h-full gap-3">
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                clsx(
                  'flex items-center border-b-2 px-1',
                  isActive
                    ? 'border-accent text-text'
                    : 'border-transparent text-text-muted hover:text-text',
                )
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
        <div data-slot="header-right" className="ml-auto flex items-center gap-2">
          {right}
        </div>
      </header>
      <main className="h-[calc(100vh-44px)] min-h-0 overflow-hidden">
        <Outlet />
      </main>
    </div>
  );
}
