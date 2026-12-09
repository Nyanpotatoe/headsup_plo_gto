import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const core = vi.hoisted(() => ({ isTauri: vi.fn(() => false), invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => core);

beforeEach(() => {
  core.isTauri.mockReturnValue(false);
  core.invoke.mockReset();
});

describe('the provider choice', () => {
  it('uses the mock in the browser, without a notice', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Study' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(core.invoke).not.toHaveBeenCalled();
  });

  it('falls back to the mock with a notice when the desktop engine does not load', async () => {
    core.isTauri.mockReturnValue(true);
    core.invoke.mockRejectedValue(new Error('engine table failed to load: bad checksum'));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/bad checksum/);
    expect(screen.getByRole('heading', { name: 'Study' })).toBeInTheDocument();
  });
});
