/*
 * Lazily filled model answers: one table per (model, spot, path), one row per suit-isomorphism
 * class of the node's board. Hand features are shared by every node on the same board.
 */
import type { Board, PreflopTag } from '@/core';
import { assert } from '@/lib';
import { handOfCombo } from './combos';
import { computeFeatures } from './features';
import { boardKey, buildClassMap } from './isomorphism';
import type { ClassMap } from './isomorphism';
import { Lru } from './lru';
import { preflopClassMap } from './matrixIndex';
import { getModel } from './models/registry';
import type { HandFeatures, StrategyModel } from './models/types';
import type { NodeState, SpotConfig } from './types';

interface BoardData {
  board: Board;
  map: ClassMap;
  features: (HandFeatures | undefined)[];
}

export interface NodeTable {
  node: NodeState;
  data: BoardData;
  /** `classes × actions`, valid for the classes marked in `done`. */
  freqs: Float64Array;
  evs: Float64Array;
  done: Uint8Array;
  spot: SpotConfig;
  model: StrategyModel;
}

const MAX_CACHED_CLASSES = 1_500_000;

export class ModelTables {
  private readonly boards = new Lru<BoardData>(12, 700_000);
  private readonly tables = new Lru<NodeTable>(64, MAX_CACHED_CLASSES);
  private preflop: BoardData | null = null;

  boardData(board: Board): BoardData {
    if (board.length === 0) {
      const map = preflopClassMap();
      this.preflop ??= { board, map, features: new Array(map.reps.length) };
      return this.preflop;
    }
    const key = boardKey(board);
    let data = this.boards.get(key);
    if (!data) {
      const map = buildClassMap(board);
      data = { board, map, features: new Array(map.reps.length) };
      this.boards.set(key, data, map.reps.length);
    }
    return data;
  }

  private preflopTags(id: number): readonly PreflopTag[] {
    const data = this.boardData([]);
    return this.features(data, data.map.classOf[id] as number).preflopTags;
  }

  features(data: BoardData, cls: number): HandFeatures {
    let features = data.features[cls];
    if (!features) {
      const id = data.map.reps[cls] as number;
      const tags = data.board.length === 0 ? undefined : this.preflopTags(id);
      features = computeFeatures(handOfCombo(id), data.board, tags);
      data.features[cls] = features;
    }
    return features;
  }

  /** `node` must be a decision node of `spot`. */
  table(spot: SpotConfig, node: NodeState, modelId: string): NodeTable {
    const key = `${modelId}|${spot.id}|${node.path.join('.')}`;
    let table = this.tables.get(key);
    if (!table) {
      const data = this.boardData(node.board);
      const size = data.map.reps.length * node.actions.length;
      table = {
        node,
        data,
        spot,
        model: getModel(modelId),
        freqs: new Float64Array(size),
        evs: new Float64Array(size),
        done: new Uint8Array(data.map.reps.length),
      };
      this.tables.set(key, table, data.map.reps.length);
    }
    return table;
  }

  /** Runs the model for a class unless it already has. */
  ensure(table: NodeTable, cls: number): void {
    if (table.done[cls]) return;
    const { node, data, spot, model } = table;
    const hand = handOfCombo(data.map.reps[cls] as number);
    const { freqs, evs } = model.decide({ spot, node, hand, features: this.features(data, cls) });
    const n = node.actions.length;
    if (freqs.length !== n || evs.length !== n) {
      assert(false, `model "${model.id}" must return ${n} freqs and evs`);
    }
    table.freqs.set(freqs, cls * n);
    table.evs.set(evs, cls * n);
    table.done[cls] = 1;
  }
}
