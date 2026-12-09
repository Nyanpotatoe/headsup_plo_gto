/* Decodes the binary answer of `engine_decide` (SPEC_D 5.3). Little-endian, like every desktop target. */
import type { DecideQuality, DecideResult } from './types';

const MAGIC = 0x44435048;
const HEADER_BYTES = 48;

export function decodeDecide(buffer: ArrayBuffer): DecideResult {
  if (buffer.byteLength < HEADER_BYTES) throw new Error('engine answer is too short');
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 1) {
    throw new Error('engine answer has an unknown format');
  }
  const actions = view.getUint32(8, true);
  const n = view.getUint32(12, true);
  const m = view.getUint32(16, true);
  const quality = view.getUint32(20, true) as DecideQuality;
  if (buffer.byteLength !== HEADER_BYTES + 4 * (n * (3 + 2 * actions) + 2 * m)) {
    throw new Error('engine answer has the wrong length');
  }
  let at = HEADER_BYTES;
  const take = <T extends Uint32Array | Float32Array>(
    type: new (b: ArrayBuffer, o: number, l: number) => T,
    length: number,
  ): T => {
    const out = new type(buffer, at, length);
    at += 4 * length;
    return out;
  };
  const index = take(Uint32Array, n);
  const reach = take(Float32Array, n);
  const freqs = take(Float32Array, n * actions);
  const evs = take(Float32Array, n * actions);
  const equity = take(Float32Array, n);
  const otherIndex = take(Uint32Array, m);
  const otherReach = take(Float32Array, m);
  return {
    quality,
    summaryEv: view.getFloat64(24, true),
    totalCombos: view.getFloat64(32, true),
    seRoot: view.getFloat64(40, true),
    actions,
    acting: { index, reach, freqs, evs, equity },
    other: { index: otherIndex, reach: otherReach },
  };
}
