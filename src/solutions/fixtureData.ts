type Triple = readonly [number, number, number];
type Pair = readonly [number, number];

export interface FixtureRow {
  cards: string;
  /** SB at the root: fold, call, raise pot. */
  sb: { freqs: Triple; evs: Triple };
  /** BB facing the pot raise: fold, call. */
  bb: { freqs: Pair; evs: Pair };
}

const row = (
  cards: string,
  sbFreqs: Triple,
  sbEvs: Triple,
  bbFreqs: Pair,
  bbEvs: Pair,
): FixtureRow => ({
  cards,
  sb: { freqs: sbFreqs, evs: sbEvs },
  bb: { freqs: bbFreqs, evs: bbEvs },
});

/*
 * Invented numbers. EVs are in bb relative to folding, and the best-EV action is always the most
 * frequent one. Tests depend on these values.
 */
export const FIXTURE_ROWS: readonly FixtureRow[] = [
  row('AsAhKsKh', [0, 0, 1], [0, 1.2, 3.1], [0, 1], [0, 4.2]),
  row('AsAdJsTd', [0, 0, 1], [0, 1.0, 2.6], [0, 1], [0, 3.4]),
  row('AhAc7d2s', [0, 0.05, 0.95], [0, 0.7, 1.4], [0, 1], [0, 1.8]),
  row('AsKsQhJh', [0, 0, 1], [0, 1.0, 2.1], [0, 1], [0, 2.7]),
  row('AhKdQcJs', [0, 0.1, 0.9], [0, 0.8, 1.3], [0, 1], [0, 1.5]),
  row('AsKhKd2c', [0, 0.2, 0.8], [0, 0.6, 0.9], [0.05, 0.95], [0, 0.8]),
  row('AsKh7s2d', [0, 0.3, 0.7], [0, 0.5, 0.7], [0.15, 0.85], [0, 0.4]),
  row('AdKc8h3s', [0.05, 0.4, 0.55], [0, 0.3, 0.4], [0.45, 0.55], [0, 0.05]),
  row('KsKdQsJd', [0, 0, 1], [0, 0.9, 1.9], [0, 1], [0, 2.4]),
  row('QsQhJsTh', [0, 0, 1], [0, 0.9, 1.8], [0, 1], [0, 2.2]),
  row('JhTc9h8c', [0, 0.05, 0.95], [0, 0.7, 1.5], [0, 1], [0, 1.7]),
  row('TdTc5s4s', [0.05, 0.35, 0.6], [0, 0.3, 0.45], [0.3, 0.7], [0, 0.2]),
  row('9s8h7s6h', [0, 0.1, 0.9], [0, 0.7, 1.2], [0, 1], [0, 1.4]),
  row('8d7d6c5c', [0, 0.15, 0.85], [0, 0.6, 1.0], [0.05, 0.95], [0, 1.1]),
  row('Ad5d4s3s', [0, 0.25, 0.75], [0, 0.6, 0.9], [0.1, 0.9], [0, 0.7]),
  row('7h7c2d2s', [0.35, 0.45, 0.2], [0, 0.05, -0.1], [0.7, 0.3], [0, -0.3]),
  row('Ks8d4c3h', [0.55, 0.3, 0.15], [0, -0.05, -0.15], [0.85, 0.15], [0, -0.6]),
  row('Qd8s3h2c', [0.85, 0.1, 0.05], [0, -0.3, -0.45], [0.95, 0.05], [0, -0.9]),
  row('9c6d3s2h', [1, 0, 0], [0, -0.5, -0.8], [1, 0], [0, -1.1]),
  row('2c2d2h7s', [1, 0, 0], [0, -0.6, -0.9], [1, 0], [0, -1.2]),
];
