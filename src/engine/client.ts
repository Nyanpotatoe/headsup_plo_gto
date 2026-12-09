/* Tauri implementation of EngineClient; the browser build gets `engineUnavailable`. */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { codeOfCard } from '@/solutions/combos';
import { engineUnavailable } from './types';
import type { Analysis, EngineClient, EngineInfo, PreflopStats } from './types';

const codes = (cards: readonly string[]): number[] =>
  cards.map((c) => codeOfCard(c as Parameters<typeof codeOfCard>[0]));

const tauriClient: EngineClient = {
  available: true,
  info: () => invoke<EngineInfo>('engine_info'),
  preflop: (hand) => invoke<PreflopStats>('engine_preflop', { hand: codes(hand) }),
  // Raw body: 270,725 little-endian f32 (platform byte order is little-endian on every desktop target).
  analyze: ({ hero, board, opponent }) =>
    invoke<Analysis>(
      'engine_analyze',
      new Uint8Array(opponent.buffer, opponent.byteOffset, opponent.byteLength),
      {
        headers: { 'x-hero': codes(hero).join(','), 'x-board': codes(board).join(',') },
      },
    ),
  topRange: async (fraction) =>
    new Float32Array(await invoke<ArrayBuffer>('engine_top_range', { fraction })),
  // shortcut: rejects until the engine_decide command is wired; replaced by the provider plan.
  decide: () => Promise.reject(new Error('Engine decisions are not wired yet.')),
};

export function createEngineClient(): EngineClient {
  return isTauri() ? tauriClient : engineUnavailable;
}
