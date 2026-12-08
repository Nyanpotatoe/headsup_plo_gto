import type { GroupStat } from '@/solutions';

/** Reach-weighted union of groups; `freqs` and `ev` are zero when nothing is in range. */
export function combineStats(key: string, stats: readonly GroupStat[]): GroupStat {
  const combos = stats.reduce((sum, s) => sum + s.combos, 0);
  const average = (pick: (s: GroupStat) => number) =>
    combos > 0 ? stats.reduce((sum, s) => sum + pick(s) * s.combos, 0) / combos : 0;
  const width = Math.max(0, ...stats.map((s) => s.freqs.length));
  return {
    key,
    combos,
    freqs: Array.from({ length: width }, (_, i) => average((s) => s.freqs[i] ?? 0)),
    ev: average((s) => s.ev),
  };
}
