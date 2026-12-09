import { beforeEach, describe, expect, it } from 'vitest';
import { useOpponentStore } from '@/engine/profileStore';
import { DEFAULT_CONFIG } from './drills';
import { createTreeProvider } from './testProvider';
import { usePracticeStore } from './usePracticeStore';

beforeEach(() => {
  usePracticeStore.getState().quit();
  useOpponentStore.setState({ heroSeat: 'SB' });
});

describe('dealing', () => {
  it('sets the exploiting seat before it fetches the ranges', async () => {
    const seen: string[] = [];
    const base = createTreeProvider();
    const provider = {
      ...base,
      async getRange(...args: Parameters<typeof base.getRange>) {
        seen.push(useOpponentStore.getState().heroSeat);
        return base.getRange(...args);
      },
    };
    const state = usePracticeStore.getState();
    state.setConfig({ ...DEFAULT_CONFIG, drill: 'bb-vs-open', seed: 5 });
    await state.startSession(provider);
    expect(usePracticeStore.getState().hand?.heroSeat).toBe('BB');
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(['BB']));
  });
});
