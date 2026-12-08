import { describe, expect, it, vi } from 'vitest';
import { parseHand } from '@/core';
import { COMBO_COUNT, comboOfHand } from '@/solutions/combos';
import vectors from '../../engine/data/test_vectors.json';
import { createEngineClient } from './client';
import { engineUnavailable } from './types';

const core = vi.hoisted(() => ({ isTauri: vi.fn(() => false), invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => core);

describe('createEngineClient', () => {
  it('falls back to engineUnavailable outside Tauri', async () => {
    expect(createEngineClient()).toBe(engineUnavailable);
    await expect(engineUnavailable.info()).rejects.toThrow(/desktop app/);
  });

  it('sends analyze as a raw body with card headers inside Tauri', async () => {
    core.isTauri.mockReturnValue(true);
    core.invoke.mockResolvedValue({ kind: 'preflop', eqNow: 0.5, boards: 1 });
    const client = createEngineClient();
    const opponent = new Float32Array(COMBO_COUNT).fill(1);
    await client.analyze({ hero: parseHand('AsAhKsKh'), board: [], opponent });
    const [cmd, body, options] = core.invoke.mock.calls[0] as [string, Uint8Array, { headers: Record<string, string> }];
    expect(cmd).toBe('engine_analyze');
    expect(body.byteLength).toBe(COMBO_COUNT * 4);
    expect(options.headers).toEqual({ 'x-hero': '51,50,47,46', 'x-board': '' });
    core.isTauri.mockReturnValue(false);
  });
});

describe('engine/data/test_vectors.json', () => {
  it('uses the app combo id as the engine hand index', () => {
    expect(vectors).toHaveLength(50);
    for (const v of vectors) {
      expect(comboOfHand(parseHand(v.hand))).toBe(v.comboId);
      expect(v.handIndex).toBe(v.comboId);
    }
  });
});
