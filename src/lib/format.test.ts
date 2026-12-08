import { describe, expect, it } from 'vitest';
import { fmtBb, fmtCombos, fmtPct } from './format';

describe('fmtPct', () => {
  it('uses one decimal', () => {
    expect(fmtPct(0.1234)).toBe('12.3%');
    expect(fmtPct(1)).toBe('100.0%');
    expect(fmtPct(0.001)).toBe('0.1%');
  });

  it('shows anything under 0.1% as 0%', () => {
    expect(fmtPct(0)).toBe('0%');
    expect(fmtPct(0.00099)).toBe('0%');
  });
});

describe('fmtBb', () => {
  it('uses two decimals', () => {
    expect(fmtBb(1.234)).toBe('1.23');
    expect(fmtBb(97)).toBe('97.00');
    expect(fmtBb(-2.5)).toBe('-2.50');
    expect(fmtBb(1234.5)).toBe('1,234.50');
  });

  it('never shows negative zero', () => {
    expect(fmtBb(-0.001)).toBe('0.00');
  });
});

describe('fmtCombos', () => {
  it('groups thousands with one decimal', () => {
    expect(fmtCombos(1234.5)).toBe('1,234.5');
    expect(fmtCombos(6)).toBe('6.0');
    expect(fmtCombos(270725)).toBe('270,725.0');
  });
});
