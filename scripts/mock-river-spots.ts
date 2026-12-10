// Writes engine/data/mock_river_spots.bin: the mock heuristic strategy for the big blind's first
// decision on 8 seeded river spots (single-raised pot, checked down), for the layer D tests.
// Run: npx vitest run --config scripts/vitest.mock-river-spots.config.ts
// File: u32 LE header length, JSON header, then per spot, for every hand that misses the board in
// hand-index order, one byte per action except the first: round(255 * frequency). The first action
// (check) is the remainder, so a hand the mock gives no weight to checks.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { fullDeck } from '@/core';
import { comboOfHand, handOfCombo } from '@/solutions/combos';
import { createMockProvider } from '@/solutions/mockProvider';
import { boardStep } from '@/solutions/types';

const SPOTS = 8;
const COMBOS = 270_725;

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

it('writes the mock river spots', async () => {
  const r = rng(20261210);
  const provider = createMockProvider();
  const header: { path: string[]; actions: string[]; hands: number }[] = [];
  const chunks: Buffer[] = [];
  for (let s = 0; s < SPOTS; s++) {
    const deck = fullDeck();
    const board = Array.from({ length: 5 }, () => deck.splice(Math.floor(r() * deck.length), 1)[0]!);
    const path = ['r100', 'c', boardStep(board.slice(0, 3)), 'x', 'x', boardStep([board[3]!]), 'x', 'x', boardStep([board[4]!])];
    const strat = await provider.getStrategy('hu-100', path);
    const actions = strat.node.actions.map((a) => a.id);
    const n = actions.length;
    const byCombo = new Map<number, number[]>();
    for (const h of strat.hands) byCombo.set(comboOfHand(h.hand), [...h.freqs]);
    const buf: number[] = [];
    let live = 0;
    for (let id = 0; id < COMBOS; id++) {
      if (handOfCombo(id).some((c) => board.includes(c))) continue;
      live++;
      const f = byCombo.get(id);
      for (let a = 1; a < n; a++) buf.push(f ? Math.round(255 * f[a]!) : 0);
    }
    header.push({ path, actions, hands: live });
    chunks.push(Buffer.from(buf));
  }
  const head = Buffer.from(JSON.stringify({ version: 1, spots: header }));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  writeFileSync(fileURLToPath(new URL('../engine/data/mock_river_spots.bin', import.meta.url)), Buffer.concat([len, head, ...chunks]));
});
