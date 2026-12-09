import type { Board, Card, Hand, HandKey, MatrixCell, MatrixSelection, Player, Street } from '@/core';

export type ActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

export interface Action {
  id: string;            // unique within node, stable: 'f','x','c','b33','b66','b100','r100','allin'
  kind: ActionKind;
  /** Total chips the actor has committed on this street after taking the action. */
  amount: number;
  /** Bet/raise size as a fraction of pot-limit-relevant pot (e.g. 0.33, 1). Undefined for passive actions. */
  sizeFrac?: number;
  label: string;         // 'Fold', 'Check', 'Call 2', 'Bet 66%', 'Raise Pot', 'All-in 97'
}

/** One step of a path: an action id, or a dealt board segment like 'board:Ks7d2c'. */
export type PathStep = string;
export type ActionPath = readonly PathStep[];

export interface SizingConfig {
  preflopRaiseFracs: readonly number[];      // e.g. [1] = pot only
  maxPreflopRaises: number;                  // e.g. 4 (open, 3bet, 4bet, 5bet→allin)
  postflopBetFracs: readonly number[];       // e.g. [0.33, 0.66, 1]
  postflopRaiseFracs: readonly number[];     // e.g. [1]
  maxPostflopRaises: number;                 // per street, e.g. 3
}

export interface SpotConfig {
  id: string;            // 'hu-100'
  name: string;          // 'HU Cash 100bb'
  stackBb: number;
  sb: number;            // 0.5
  bb: number;            // 1
  sizing: SizingConfig;
}

export interface NodeState {
  spotId: string;
  path: ActionPath;
  street: Street;
  board: Board;
  pot: number;                         // total in middle incl. current street commitments
  stacks: Readonly<Record<Player, number>>;     // behind
  committed: Readonly<Record<Player, number>>;  // this street
  toAct: Player | null;                // null when terminal or awaiting board
  awaitingBoard: boolean;              // chance node: next step must be 'board:...'
  terminal: null | { kind: 'fold'; winner: Player } | { kind: 'showdown' };
  actions: readonly Action[];          // empty if no one to act
}

export interface HandStrategy {
  key: HandKey;
  hand: Hand;
  weight: number;                      // reach weight of this combo for toAct, 0..1
  freqs: readonly number[];            // aligned to node.actions, sums to 1
  evs: readonly number[];              // bb, aligned to node.actions
  equity?: number;                     // 0..1 vs opponent range, optional
}

export interface StrategySummary {
  freqs: readonly number[];            // weight-averaged over all hands
  totalCombos: number;                 // sum of weights
  ev: number;                          // weight-averaged EV of the strategy
}

export interface NodeStrategy {
  node: NodeState;
  hands: readonly HandStrategy[];      // only hands with weight > 0
  summary: StrategySummary;
  /** Engine providers only: 0 exact, 1 sampled lookahead, 2 depth-limited. Absent means exact (mock). */
  quality?: 0 | 1 | 2;
  /** Engine providers only: standard error of the root EV in bb (0 when exact). */
  seRoot?: number;
  /** Engine providers only: false while the opponent's per-hand EVs are still being computed. */
  evsReady?: boolean;
}

export interface StrategyQuery {
  /** Only return hands whose key/cards match; summary is always over the full range. */
  handFilter?: (h: Hand) => boolean;
  limit?: number;
}

/** Aggregate over a group of combos (a matrix cell, a low-pair option, a category). */
export interface GroupStat {
  key: string;
  combos: number;                      // sum of reach weights
  freqs: readonly number[];            // weight-averaged, aligned to node.actions
  ev: number;
}

export interface MatrixStats {
  /** All 169 cells (zero-combo cells included), computed over the range after `filter`. */
  cells: Readonly<Record<MatrixCell, GroupStat>>;
  /** Options for the 3rd/4th card dropdown under `selection.cell` (empty if no cell). */
  lowPairs: readonly GroupStat[];
  totalCombos: number;
}

export interface SolutionProvider {
  readonly id: string;
  /** Aggregates for the matrix + low-pair dropdown. Suits in `selection` narrow `lowPairs` and cells alike. */
  getMatrix(spotId: string, path: ActionPath, selection: MatrixSelection): Promise<MatrixStats>;
  listSpots(): Promise<readonly SpotConfig[]>;
  getNode(spotId: string, path: ActionPath): Promise<NodeState>;
  getStrategy(spotId: string, path: ActionPath, query?: StrategyQuery): Promise<NodeStrategy>;
  getHandStrategy(spotId: string, path: ActionPath, hand: Hand): Promise<HandStrategy | null>;
  /** Reach-weighted range of `player` at this node (for practice dealing and equity). */
  getRange(spotId: string, path: ActionPath, player: Player): Promise<readonly { hand: Hand; weight: number }[]>;
}

export const boardStep = (cards: readonly Card[]): PathStep => `board:${cards.join('')}`;
export const isBoardStep = (s: PathStep): boolean => s.startsWith('board:');
