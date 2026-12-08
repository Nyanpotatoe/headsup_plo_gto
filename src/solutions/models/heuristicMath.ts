export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** Piecewise-linear interpolation over increasing `xs`, flat beyond both ends. */
export function interpolate(xs: readonly number[], ys: readonly number[], x: number): number {
  let i = 1;
  while (i < xs.length - 1 && x > (xs[i] as number)) i++;
  const x0 = xs[i - 1] as number;
  const y0 = ys[i - 1] as number;
  const t = clamp((x - x0) / ((xs[i] as number) - x0), 0, 1);
  return y0 + t * ((ys[i] as number) - y0);
}

/**
 * softmax(evs / temperature), with frequencies under `floor` removed and the rest renormalized, so
 * the highest-EV action always has the highest frequency. Returns a new array.
 */
export function mixByEv(evs: readonly number[], temperature: number, floor: number): number[] {
  const n = evs.length;
  const freqs = new Array<number>(n);
  let best = -Infinity;
  for (let i = 0; i < n; i++) if ((evs[i] as number) > best) best = evs[i] as number;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const f = Math.exp(((evs[i] as number) - best) / temperature);
    freqs[i] = f;
    total += f;
  }
  let kept = 0;
  for (let i = 0; i < n; i++) {
    const f = (freqs[i] as number) / total;
    freqs[i] = f < floor ? 0 : f;
    kept += freqs[i] as number;
  }
  for (let i = 0; i < n; i++) freqs[i] = (freqs[i] as number) / kept;
  return freqs;
}
