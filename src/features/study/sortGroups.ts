import type { HandGroup } from './handGroups';
import type { Sort, SortKey } from './useStudyStore';

function sortValue(key: SortKey): (group: HandGroup) => number {
  if (key === 'weight') return (g) => g.weight;
  if (key === 'ev') return (g) => g.bestEv;
  const [column, index] = key.split(':');
  const a = Number(index);
  // A column of an action this node doesn't have sorts nothing.
  return column === 'freq' ? (g) => g.freqs[a] ?? 0 : (g) => g.evs[a] ?? 0;
}

const DIGIT = 0x10000;
const TOP = 0xffffffff;

/**
 * Stable radix sort over values quantized to 32 bits. A postflop table can hold 200k rows, where
 * a comparator sort would stall the page for a tenth of a second or more.
 */
export function sortGroups(groups: readonly HandGroup[], sort: Sort | null): readonly HandGroup[] {
  if (!sort) return groups;
  const n = groups.length;
  const read = sortValue(sort.key);
  const values = new Float64Array(n);
  let min = Infinity;
  let max = -Infinity;
  groups.forEach((group, i) => {
    const v = read(group);
    values[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  });
  const scale = max > min ? TOP / (max - min) : 0;
  const keys = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const rising = Math.round(((values[i] as number) - min) * scale);
    keys[i] = sort.ascending ? rising : TOP - rising;
  }

  let order = new Int32Array(n);
  let next = new Int32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  for (const shift of [0, 16]) {
    const starts = new Int32Array(DIGIT + 1);
    for (let i = 0; i < n; i++) {
      const slot = (((keys[i] as number) >>> shift) & 0xffff) + 1;
      starts[slot] = (starts[slot] as number) + 1;
    }
    for (let d = 1; d <= DIGIT; d++) starts[d] = (starts[d] as number) + (starts[d - 1] as number);
    for (const i of order) {
      const digit = ((keys[i] as number) >>> shift) & 0xffff;
      const at = starts[digit] as number;
      next[at] = i;
      starts[digit] = at + 1;
    }
    [order, next] = [next, order];
  }
  return Array.from(order, (i) => groups[i] as HandGroup);
}
