/*
 * Turns a strategy model into ranges and node strategies. Runs inside the worker.
 * A combo's reach weight is the product of the model's frequencies for the actions its owner took
 * on the way to the node.
 */
import { formatCards } from '@/core';
import type { Hand, MatrixSelection, Player } from '@/core';
import { assert } from '@/lib';
import { comboOfHand, handOfCombo } from './combos';
import { matchesTraits } from './filter';
import type { HandFilterSpec } from './filter';
import { Lru } from './lru';
import { createMatrixMatcher } from './matrixIndex';
import { matrixStats } from './matrixStats';
import { ModelTables } from './modelTables';
import type { NodeTable } from './modelTables';
import { handReader } from './packed';
import type { PackedHands, PackedRange, PackedStrategy } from './packed';
import type { FilteredStrategyQuery } from './requests';
import { applyStep, nodeAt, rootNode } from './tree';
import { isBoardStep } from './types';
import type {
  ActionPath,
  HandStrategy,
  MatrixStats,
  NodeState,
  NodeStrategy,
  SpotConfig,
  StrategySummary,
} from './types';

/** Combos reaching a node less often than this are treated as out of range. */
export const MIN_WEIGHT = 1e-4;

interface Decision {
  table: NodeTable;
  action: number;
}

interface NodeData {
  node: NodeState;
  /** Null when nobody is to act. */
  table: NodeTable | null;
  combos: Int32Array;
  weights: Float64Array;
  summary: StrategySummary;
}

export class RangeEngine {
  private readonly tables = new ModelTables();
  private readonly nodes = new Lru<NodeData>(20, 1_500_000);

  /** The node, plus the decisions `player` (default: whoever is to act) made to get there. */
  private walk(spot: SpotConfig, path: ActionPath, modelId: string, player?: Player) {
    const node = nodeAt(spot, path);
    const owner = player ?? node.toAct;
    const history: Decision[] = [];
    let before = rootNode(spot);
    for (const step of path) {
      if (!isBoardStep(step) && before.toAct === owner) {
        const action = before.actions.findIndex((a) => a.id === step);
        history.push({ table: this.tables.table(spot, before, modelId), action });
      }
      before = applyStep(spot, before, step);
    }
    return { node, history };
  }

  private reach(history: readonly Decision[], id: number): number {
    let weight = 1;
    for (const { table, action } of history) {
      const cls = table.data.map.classOf[id] as number;
      this.tables.ensure(table, cls);
      weight *= table.freqs[cls * table.node.actions.length + action] as number;
      if (weight === 0) break;
    }
    return weight;
  }

  /** The combos still in range on the node's board, highest first. */
  private range(node: NodeState, history: readonly Decision[]): PackedRange {
    const { classOf, reps } = this.tables.boardData(node.board).map;
    // Every ancestor board has at least this board's symmetries, so a class shares one weight.
    const byClass = new Float64Array(reps.length);
    reps.forEach((rep, cls) => (byClass[cls] = this.reach(history, rep)));
    const combos = new Int32Array(classOf.length);
    const weights = new Float64Array(classOf.length);
    let count = 0;
    for (let id = classOf.length - 1; id >= 0; id--) {
      const cls = classOf[id] as number;
      if (cls < 0 || (byClass[cls] as number) < MIN_WEIGHT) continue;
      combos[count] = id;
      weights[count++] = byClass[cls] as number;
    }
    return { combos: combos.slice(0, count), weights: weights.slice(0, count) };
  }

  private nodeData(spot: SpotConfig, path: ActionPath, modelId: string): NodeData {
    const key = `${modelId}|${spot.id}|${path.join('.')}`;
    const cached = this.nodes.get(key);
    if (cached) return cached;

    const { node, history } = this.walk(spot, path, modelId);
    const table = node.toAct === null ? null : this.tables.table(spot, node, modelId);
    const { combos, weights } = table
      ? this.range(node, history)
      : { combos: new Int32Array(0), weights: new Float64Array(0) };

    const n = node.actions.length;
    const freqs = new Array<number>(n).fill(0);
    let totalCombos = 0;
    let ev = 0;
    if (table) {
      combos.forEach((id, i) => {
        const cls = table.data.map.classOf[id] as number;
        this.tables.ensure(table, cls);
        const weight = weights[i] as number;
        totalCombos += weight;
        for (let a = 0; a < n; a++) {
          const share = weight * (table.freqs[cls * n + a] as number);
          freqs[a] = (freqs[a] as number) + share;
          ev += share * (table.evs[cls * n + a] as number);
        }
      });
    }
    const summary: StrategySummary = {
      freqs: freqs.map((f) => (totalCombos > 0 ? f / totalCombos : 0)),
      totalCombos,
      ev: totalCombos > 0 ? ev / totalCombos : 0,
    };
    const data = { node, table, combos, weights, summary };
    this.nodes.set(key, data, combos.length);
    return data;
  }

  private matching(data: NodeData, spec: HandFilterSpec): number[] {
    const { table, combos, weights } = data;
    if (!table) return [];
    const inMatrix = spec.matrix ? createMatrixMatcher(spec.matrix) : null;
    const rows: number[] = [];
    combos.forEach((id, i) => {
      const matches = matchesTraits(handOfCombo(id), spec, weights[i] as number, {
        features: () => this.tables.features(table.data, table.data.map.classOf[id] as number),
        inMatrix: () => inMatrix?.(id) ?? true,
      });
      if (matches) rows.push(i);
    });
    return rows;
  }

  /** `computeNodeStrategy` in transferable form. The summary always covers the unfiltered range. */
  packedStrategy(
    spot: SpotConfig,
    path: ActionPath,
    modelId: string,
    spec?: HandFilterSpec,
  ): PackedStrategy {
    const data = this.nodeData(spot, path, modelId);
    const { node, table, summary } = data;
    const rows = spec ? this.matching(data, spec) : null;
    const size = rows ? rows.length : data.combos.length;
    const combos = new Int32Array(size);
    const weights = new Float64Array(size);
    const classes = new Int32Array(size);
    const n = node.actions.length;
    const local = new Int32Array(table?.data.map.reps.length ?? 0).fill(-1);
    const used: number[] = [];
    for (let i = 0; i < size; i++) {
      assert(table, 'a range needs a decision node');
      const row = rows ? (rows[i] as number) : i;
      const id = data.combos[row] as number;
      const cls = table.data.map.classOf[id] as number;
      if (local[cls] === -1) local[cls] = used.push(cls) - 1;
      combos[i] = id;
      weights[i] = data.weights[row] as number;
      classes[i] = local[cls] as number;
    }
    const hands: PackedHands = {
      combos,
      weights,
      classes,
      classCombos: new Int32Array(used.length),
      actionCount: n,
      freqs: new Float64Array(used.length * n),
      evs: new Float64Array(used.length * n),
    };
    if (table) {
      used.forEach((cls, i) => {
        hands.classCombos[i] = table.data.map.reps[cls] as number;
        hands.freqs.set(table.freqs.subarray(cls * n, (cls + 1) * n), i * n);
        hands.evs.set(table.evs.subarray(cls * n, (cls + 1) * n), i * n);
      });
    }
    return { node, hands, summary };
  }

  computeNodeStrategy(
    spot: SpotConfig,
    path: ActionPath,
    modelId: string,
    query: FilteredStrategyQuery = {},
  ): NodeStrategy {
    const { node, hands, summary } = this.packedStrategy(spot, path, modelId, query.filterSpec);
    const read = handReader(hands);
    const all = Array.from(hands.combos, (_, i) => read(i));
    const { handFilter, limit } = query;
    const kept = handFilter ? all.filter((h) => handFilter(h.hand)) : all;
    return { node, hands: kept.slice(0, limit), summary };
  }

  matrix(
    spot: SpotConfig,
    path: ActionPath,
    modelId: string,
    selection: MatrixSelection,
  ): MatrixStats {
    const { node, table, combos, weights } = this.nodeData(spot, path, modelId);
    const n = node.actions.length;
    return matrixStats(
      {
        actionCount: n,
        freqs: table?.freqs ?? new Float64Array(0),
        evs: table?.evs ?? new Float64Array(0),
        forEach: (visit) =>
          combos.forEach((id, i) => {
            assert(table, 'a range needs a decision node');
            visit(id, weights[i] as number, (table.data.map.classOf[id] as number) * n);
          }),
      },
      selection,
    );
  }

  /**
   * Unlike a node's range, this answers for any hand the board allows, including ones that reach
   * the node rarely or never (a trainee can take any line). `weight` says how often it does.
   */
  handStrategy(
    spot: SpotConfig,
    path: ActionPath,
    modelId: string,
    hand: Hand,
  ): HandStrategy | null {
    const { node, history } = this.walk(spot, path, modelId);
    if (node.toAct === null) return null;
    const id = comboOfHand(hand);
    const table = this.tables.table(spot, node, modelId);
    const { classOf, reps } = table.data.map;
    const cls = classOf[id] as number;
    if (cls < 0) return null;
    this.tables.ensure(table, cls);
    const n = node.actions.length;
    return {
      key: formatCards(handOfCombo(reps[cls] as number)),
      hand: handOfCombo(id),
      weight: this.reach(history, id),
      freqs: Array.from(table.freqs.subarray(cls * n, (cls + 1) * n)),
      evs: Array.from(table.evs.subarray(cls * n, (cls + 1) * n)),
    };
  }

  playerRange(spot: SpotConfig, path: ActionPath, modelId: string, player: Player): PackedRange {
    const { node, history } = this.walk(spot, path, modelId, player);
    return this.range(node, history);
  }
}
