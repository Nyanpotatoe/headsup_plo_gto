import {
  MATRIX_CELLS,
  formatCards,
  lowPairOf,
  lowPairOptions,
  matchesMatrixSelection,
  matrixCellOf,
  parseHand,
  sortByRankDesc,
} from '@/core';
import type { Hand, MatrixSelection, Player } from '@/core';
import { assert } from '@/lib';
import { FIXTURE_ROWS } from './fixtureData';
import type {
  ActionPath,
  GroupStat,
  HandStrategy,
  MatrixStats,
  NodeState,
  SolutionProvider,
  SpotConfig,
} from './types';

const SPOT: SpotConfig = {
  id: 'fixture',
  name: 'Fixture 100bb',
  stackBb: 100,
  sb: 0.5,
  bb: 1,
  sizing: {
    preflopRaiseFracs: [1],
    maxPreflopRaises: 4,
    postflopBetFracs: [0.33, 0.66, 1],
    postflopRaiseFracs: [1],
    maxPostflopRaises: 3,
  },
};

const ROOT: NodeState = {
  spotId: SPOT.id,
  path: [],
  street: 'preflop',
  board: [],
  pot: 1.5,
  stacks: { SB: 99.5, BB: 99 },
  committed: { SB: 0.5, BB: 1 },
  toAct: 'SB',
  awaitingBoard: false,
  terminal: null,
  actions: [
    { id: 'f', kind: 'fold', amount: 0.5, label: 'Fold' },
    { id: 'c', kind: 'call', amount: 1, label: 'Call 0.5' },
    { id: 'r100', kind: 'raise', amount: 3, sizeFrac: 1, label: 'Raise Pot' },
  ],
};

const FACING_RAISE: NodeState = {
  ...ROOT,
  path: ['r100'],
  pot: 4,
  stacks: { SB: 97, BB: 99 },
  committed: { SB: 3, BB: 1 },
  toAct: 'BB',
  actions: [
    { id: 'f', kind: 'fold', amount: 1, label: 'Fold' },
    { id: 'c', kind: 'call', amount: 3, label: 'Call 2' },
  ],
};

const closed = { toAct: null, actions: [] } as const;

/*
 * The only paths the fixture knows. Limping (`c` at the root) leads to a BB decision it has no
 * data for, so it is rejected like any other unknown path.
 */
const NODES: readonly NodeState[] = [
  ROOT,
  FACING_RAISE,
  { ...ROOT, ...closed, path: ['f'], terminal: { kind: 'fold', winner: 'BB' } },
  { ...FACING_RAISE, ...closed, path: ['r100', 'f'], terminal: { kind: 'fold', winner: 'SB' } },
  {
    ...FACING_RAISE,
    ...closed,
    path: ['r100', 'c'],
    street: 'flop',
    pot: 6,
    stacks: { SB: 97, BB: 97 },
    committed: { SB: 0, BB: 0 },
    awaitingBoard: true,
  },
];

const ROWS = FIXTURE_ROWS.map((r) => ({ ...r, hand: parseHand(r.cards) }));

const keyOf = (hand: Hand): string => formatCards(sortByRankDesc(hand));

function findNode(spotId: string, path: ActionPath): NodeState {
  assert(spotId === SPOT.id, `unknown spot: "${spotId}"`);
  const node = NODES.find((n) => n.path.join('.') === path.join('.'));
  assert(node, `path not in fixture: "${path.join('.')}"`);
  return node;
}

/** Probability that `player` still holds the row's hand after their own actions on `path`. */
function reach(row: (typeof ROWS)[number], path: ActionPath, player: Player): number {
  const [sbStep, bbStep] = path;
  const [step, node, freqs] =
    player === 'SB' ? [sbStep, ROOT, row.sb.freqs] : [bbStep, FACING_RAISE, row.bb.freqs];
  if (step === undefined) return 1;
  return freqs[node.actions.findIndex((a) => a.id === step)] ?? 0;
}

function rangeAt(node: NodeState): HandStrategy[] {
  const { toAct } = node;
  if (toAct === null) return [];
  return ROWS.map((row) => {
    const { freqs, evs } = toAct === 'SB' ? row.sb : row.bb;
    return {
      key: keyOf(row.hand),
      hand: row.hand,
      weight: reach(row, node.path, toAct),
      freqs,
      evs,
    };
  }).filter((h) => h.weight > 0);
}

function aggregate(key: string, hands: readonly HandStrategy[], actionCount: number): GroupStat {
  let combos = 0;
  let ev = 0;
  const freqs = new Array<number>(actionCount).fill(0);
  for (const h of hands) {
    combos += h.weight;
    h.freqs.forEach((f, i) => {
      freqs[i] = (freqs[i] ?? 0) + f * h.weight;
      ev += f * (h.evs[i] ?? 0) * h.weight;
    });
  }
  if (combos === 0) return { key, combos, freqs, ev: 0 };
  return { key, combos, freqs: freqs.map((f) => f / combos), ev: ev / combos };
}

function matrixAt(node: NodeState, selection: MatrixSelection): MatrixStats {
  const range = rangeAt(node);
  const n = node.actions.length;
  // The selected cell must not narrow the grid, or every other cell would go blank.
  const gridFilter: MatrixSelection = { ...selection, cell: null };
  const shown = range.filter((h) => matchesMatrixSelection(h.hand, gridFilter));
  const cells = Object.fromEntries(
    MATRIX_CELLS.map((cell) => [
      cell,
      aggregate(
        cell,
        shown.filter((h) => matrixCellOf(h.hand) === cell),
        n,
      ),
    ]),
  );
  const { cell } = selection;
  let lowPairs: GroupStat[] = [];
  if (cell !== null) {
    // Likewise, the chosen low pair must not narrow its own dropdown.
    const inCell = range.filter((h) => matchesMatrixSelection(h.hand, { ...selection, low: null }));
    lowPairs = lowPairOptions(cell).map((low) =>
      aggregate(
        low,
        inCell.filter((h) => lowPairOf(h.hand) === low),
        n,
      ),
    );
  }
  return { cells, lowPairs, totalCombos: aggregate('all', shown, n).combos };
}

/** A tiny hand-written solution for UI tests. See `fixtureData.ts` for the numbers. */
export function createFixtureProvider(): SolutionProvider {
  return {
    id: 'fixture',
    async listSpots() {
      return [SPOT];
    },
    async getNode(spotId, path) {
      return findNode(spotId, path);
    },
    async getMatrix(spotId, path, selection) {
      return matrixAt(findNode(spotId, path), selection);
    },
    async getStrategy(spotId, path, query) {
      const node = findNode(spotId, path);
      const range = rangeAt(node);
      const { freqs, combos, ev } = aggregate('all', range, node.actions.length);
      const filter = query?.handFilter;
      const matching = filter ? range.filter((h) => filter(h.hand)) : range;
      return {
        node,
        hands: matching.slice(0, query?.limit),
        summary: { freqs, totalCombos: combos, ev },
      };
    },
    async getHandStrategy(spotId, path, hand) {
      const key = keyOf(hand);
      return rangeAt(findNode(spotId, path)).find((h) => h.key === key) ?? null;
    },
    async getRange(spotId, path, player) {
      findNode(spotId, path);
      return ROWS.map((row) => ({ hand: row.hand, weight: reach(row, path, player) })).filter(
        (entry) => entry.weight > 0,
      );
    },
  };
}
