import { describe, expect, it } from 'vitest';
import { decodeDecide } from './decode';

function encode(n: number, m: number, a: number): ArrayBuffer {
  const buffer = new ArrayBuffer(48 + 4 * (n * (3 + 2 * a) + 2 * m));
  const view = new DataView(buffer);
  [0x44435048, 1, a, n, m, 2].forEach((v, i) => view.setUint32(4 * i, v, true));
  [1.5, 7, 0.25].forEach((v, i) => view.setFloat64(24 + 8 * i, v, true));
  let at = 48;
  const u32 = (xs: number[]) => xs.forEach((x) => (view.setUint32(at, x, true), (at += 4)));
  const f32 = (xs: number[]) => xs.forEach((x) => (view.setFloat32(at, x, true), (at += 4)));
  u32(Array.from({ length: n }, (_, i) => 10 + i));
  f32(Array.from({ length: n }, () => 1));
  f32(Array.from({ length: n * a }, (_, i) => i));
  f32(Array.from({ length: n * a }, (_, i) => -i));
  f32(Array.from({ length: n }, () => Number.NaN));
  u32(Array.from({ length: m }, (_, i) => 100 + i));
  f32(Array.from({ length: m }, () => 0.5));
  return buffer;
}

describe('decodeDecide', () => {
  it('reads the wire format of SPEC_D 5.3', () => {
    const r = decodeDecide(encode(3, 2, 4));
    expect(r).toMatchObject({
      quality: 2,
      summaryEv: 1.5,
      totalCombos: 7,
      seRoot: 0.25,
      actions: 4,
    });
    expect([...r.acting.index]).toEqual([10, 11, 12]);
    expect(r.acting.freqs[5]).toBe(5);
    expect(r.acting.evs[5]).toBe(-5);
    expect(Number.isNaN(r.acting.equity[0])).toBe(true);
    expect([...r.other.index]).toEqual([100, 101]);
    expect([...r.other.reach]).toEqual([0.5, 0.5]);
  });

  it('rejects a wrong magic or length', () => {
    const bad = encode(1, 1, 2);
    new DataView(bad).setUint32(0, 1, true);
    expect(() => decodeDecide(bad)).toThrow(/format/);
    expect(() => decodeDecide(encode(2, 1, 2).slice(0, 100))).toThrow(/length/);
    expect(() => decodeDecide(new ArrayBuffer(8))).toThrow(/short/);
  });
});
