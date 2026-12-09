// Writes engine/data/tree_vectors.json: node states of the TS bet tree for the Rust port to match.
// Run with `npm run tree-vectors`. It is a vitest file only so the `@/` alias and the repo's TS
// pipeline apply; it is not part of the normal test run.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { fullDeck } from '@/core';
import { SPOTS } from '@/solutions/spots';
import { applyStep, nodeAt, rootNode } from '@/solutions/tree';
import { boardStep } from '@/solutions/types';
import type { NodeState, SpotConfig } from '@/solutions/types';

const testSpot = (stackBb: number): SpotConfig => ({ ...SPOTS[0]!, id: `test-${stackBb}`, name: `test ${stackBb}`, stackBb });
const SPOT_LIST: SpotConfig[] = [...SPOTS, testSpot(40), testSpot(15), testSpot(8)];

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Policy = 'uniform' | 'aggressive' | 'passive' | 'allin' | 'smallest';

function pick(node: NodeState, policy: Policy, r: () => number): string {
  const ids = node.actions.map((a) => a.id);
  const aggr = node.actions.filter((a) => a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin');
  if (policy === 'passive') return ids.find((i) => i === 'c' || i === 'x') ?? ids[0]!;
  if (policy === 'allin') return aggr.length > 0 && r() < 0.8 ? aggr[aggr.length - 1]!.id : ids[Math.floor(r() * ids.length)]!;
  if (policy === 'smallest') return aggr.length > 0 && r() < 0.8 ? aggr[0]!.id : ids[Math.floor(r() * ids.length)]!;
  if (policy === 'aggressive') return aggr.length > 0 && r() < 0.85 ? aggr[Math.floor(r() * aggr.length)]!.id : ids[Math.floor(r() * ids.length)]!;
  return ids[Math.floor(r() * ids.length)]!;
}

function walk(spot: SpotConfig, policy: Policy, r: () => number): string[] {
  let node = rootNode(spot);
  const path: string[] = [];
  const deck = fullDeck();
  while (!node.terminal) {
    let step: string;
    if (node.awaitingBoard) {
      const n = node.board.length === 0 ? 3 : 1;
      const free = deck.filter((c) => !node.board.includes(c));
      const cards = [];
      for (let i = 0; i < n; i++) cards.push(free.splice(Math.floor(r() * free.length), 1)[0]!);
      step = boardStep(cards);
    } else {
      step = pick(node, policy, r);
    }
    path.push(step);
    node = applyStep(spot, node, step);
    // Stop some walks early so non-terminal nodes are covered too.
    if (r() < 0.04) break;
  }
  return path;
}

/** Every preflop line (all legal actions), ending at the first node that awaits a board. */
function preflopLines(spot: SpotConfig): string[][] {
  const out: string[][] = [];
  const visit = (path: string[]): void => {
    const node = nodeAt(spot, path);
    out.push(path);
    if (node.terminal || node.awaitingBoard) return;
    for (const a of node.actions) visit([...path, a.id]);
  };
  visit([]);
  return out;
}

it('writes the tree vectors', () => {
  const r = rng(20261209);
  const paths: { spot: SpotConfig; path: string[] }[] = [];
  for (const spot of SPOT_LIST) {
    for (const p of preflopLines(spot)) paths.push({ spot, path: p });
    const policies: [Policy, number][] = [['uniform', 40], ['aggressive', 40], ['passive', 8], ['allin', 16], ['smallest', 16]];
    for (const [policy, n] of policies) for (let i = 0; i < n; i++) paths.push({ spot, path: walk(spot, policy, r) });
  }
  const seen = new Set<string>();
  const vectors = paths
    .filter(({ spot, path }) => !seen.has(`${spot.id}|${path.join('.')}`) && seen.add(`${spot.id}|${path.join('.')}`))
    .map(({ spot, path }) => {
      const n = nodeAt(spot, path);
      const node = {
        street: n.street,
        board: n.board,
        pot: n.pot,
        stacks: [n.stacks.SB, n.stacks.BB],
        committed: [n.committed.SB, n.committed.BB],
        toAct: n.toAct,
        awaitingBoard: n.awaitingBoard,
        terminal: n.terminal,
        actions: n.actions.map((a) => ({ id: a.id, kind: a.kind, amount: a.amount, ...(a.sizeFrac === undefined ? {} : { sizeFrac: a.sizeFrac }) })),
      };
      return { spot: spot.id, path, node };
    });
  const spots = SPOT_LIST.map(({ name: _name, ...s }) => s);
  const file = fileURLToPath(new URL('../engine/data/tree_vectors.json', import.meta.url));
  writeFileSync(file, JSON.stringify({ spots, vectors }) + '\n');
  console.log(`wrote ${vectors.length} vectors`);
});
