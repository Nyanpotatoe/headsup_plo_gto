/* Tauri implementation of EngineClient; the browser build gets `engineUnavailable`. */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { codeOfCard } from '@/solutions/combos';
import { decodeDecide } from './decode';
import { PARAM_IDS, engineUnavailable } from './types';
import type { Analysis, DecideRequest, EngineClient, EngineInfo, PreflopStats } from './types';

const codes = (cards: readonly string[]): number[] =>
  cards.map((c) => codeOfCard(c as Parameters<typeof codeOfCard>[0]));

const PROGRESS_POLL_MS = 400;
let nextRequestId = 1;

async function decide(request: DecideRequest, signal?: AbortSignal) {
  const requestId = nextRequestId++;
  const aborted = () => new DOMException('The engine job was cancelled.', 'AbortError');
  if (signal?.aborted) throw aborted();
  const cancel = () => void invoke('engine_decide_cancel', { requestId });
  signal?.addEventListener('abort', cancel, { once: true });
  const poll = request.onProgress
    ? setInterval(() => {
        void invoke<number>('engine_decide_progress', { requestId }).then(request.onProgress);
      }, PROGRESS_POLL_MS)
    : undefined;
  try {
    const buffer = await invoke<ArrayBuffer>('engine_decide', {
      spotId: request.spotId,
      path: request.path,
      exploitingSeat: request.exploitingSeat,
      archetypeName: request.profile.archetype,
      params: PARAM_IDS.map((id) => request.profile.params[id]),
      wantEquity: request.wantEquity ?? false,
      wantOpponentEvs: request.wantOpponentEvs ?? false,
      solveStreet: request.solveStreet ?? false,
      pinHand: request.pinHand ?? null,
      requestId,
    });
    return decodeDecide(buffer);
  } catch (reason) {
    if (signal?.aborted) throw aborted();
    throw reason;
  } finally {
    clearInterval(poll);
    signal?.removeEventListener('abort', cancel);
  }
}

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
  decide,
};

export function createEngineClient(): EngineClient {
  return isTauri() ? tauriClient : engineUnavailable;
}
