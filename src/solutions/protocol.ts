/* The messages between `workerClient` and the engine, and the engine's side of handling them. */
import type { Hand, MatrixSelection, Player } from '@/core';
import type { HandFilterSpec } from './filter';
import type { PackedRange, PackedStrategy } from './packed';
import { RangeEngine } from './rangeEngine';
import { getSpot } from './spots';
import type { ActionPath, HandStrategy, MatrixStats } from './types';

interface NodeRequest {
  spotId: string;
  path: ActionPath;
  modelId: string;
}

export interface Protocol {
  getStrategy: { payload: NodeRequest & { filterSpec?: HandFilterSpec }; result: PackedStrategy };
  getMatrix: { payload: NodeRequest & { selection: MatrixSelection }; result: MatrixStats };
  getHandStrategy: { payload: NodeRequest & { hand: Hand }; result: HandStrategy | null };
  getRange: { payload: NodeRequest & { player: Player }; result: PackedRange };
}

export type RequestType = keyof Protocol;

export type WorkerRequest = {
  [T in RequestType]: { id: number; type: T; payload: Protocol[T]['payload'] };
}[RequestType];

export type WorkerResponse =
  | { id: number; ok: true; result: Protocol[RequestType]['result'] }
  | { id: number; ok: false; error: string };

interface Reply {
  response: WorkerResponse;
  /** Buffers to move rather than copy. The engine never hands out its cached arrays. */
  transfer: ArrayBufferLike[];
}

const buffers = (...arrays: ArrayBufferView[]): ArrayBufferLike[] => arrays.map((a) => a.buffer);

function run(engine: RangeEngine, request: WorkerRequest) {
  const { spotId, path, modelId } = request.payload;
  const spot = getSpot(spotId);
  switch (request.type) {
    case 'getStrategy': {
      const result = engine.packedStrategy(spot, path, modelId, request.payload.filterSpec);
      const { combos, weights, classes, classCombos, freqs, evs } = result.hands;
      return { result, transfer: buffers(combos, weights, classes, classCombos, freqs, evs) };
    }
    case 'getRange': {
      const result = engine.playerRange(spot, path, modelId, request.payload.player);
      return { result, transfer: buffers(result.combos, result.weights) };
    }
    case 'getMatrix':
      return {
        result: engine.matrix(spot, path, modelId, request.payload.selection),
        transfer: [],
      };
    case 'getHandStrategy':
      return {
        result: engine.handStrategy(spot, path, modelId, request.payload.hand),
        transfer: [],
      };
  }
}

export function createResponder(engine = new RangeEngine()): (request: WorkerRequest) => Reply {
  return (request) => {
    try {
      const { result, transfer } = run(engine, request);
      return { response: { id: request.id, ok: true, result }, transfer };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { response: { id: request.id, ok: false, error: message }, transfer: [] };
    }
  };
}
