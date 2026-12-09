const decimals = (digits: number) =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

const oneDecimal = decimals(1);
const twoDecimals = decimals(2);

/** Frequency in 0..1 as a percentage. Anything under 0.1% reads as `0%`. */
export function fmtPct(freq: number): string {
  if (Math.abs(freq) < 0.001) return '0%';
  return `${(freq * 100).toFixed(1)}%`;
}

/** EV or chip amount in big blinds, without the unit. */
export function fmtBb(bb: number): string {
  if (!Number.isFinite(bb)) return '–'; // an EV the engine has not computed yet
  const text = twoDecimals.format(bb);
  return text === '-0.00' ? '0.00' : text;
}

export function fmtCombos(combos: number): string {
  return oneDecimal.format(combos);
}
