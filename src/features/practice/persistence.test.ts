import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from './drills';
import {
  EMPTY_HISTORY,
  LEGACY_KEY,
  MAX_DECISIONS,
  STORAGE_KEY,
  addDecision,
  loadPersisted,
  savePersisted,
  summarize,
} from './persistence';

const stat = { grade: 'good', evLoss: 0.2, evLossPct: 0.004 } as const;
const defaults = { config: DEFAULT_CONFIG, history: EMPTY_HISTORY };

describe('persistence', () => {
  beforeEach(() => localStorage.clear());

  it('plays hands to the end and keeps each drill in its own seat by default', () => {
    expect(DEFAULT_CONFIG.playTo).toBe('hand');
    expect(DEFAULT_CONFIG.seats).toEqual({
      'sb-open': 'SB',
      'bb-vs-open': 'BB',
      'srp-bb': 'BB',
      'srp-sb': 'SB',
      full: 'random',
    });
  });

  it('round-trips settings and history', () => {
    const saved = {
      config: {
        ...DEFAULT_CONFIG,
        drill: 'full' as const,
        seats: { ...DEFAULT_CONFIG.seats, 'sb-open': 'random' as const },
        playTo: 'street' as const,
        animation: 'fast' as const,
        seed: 42,
      },
      history: addDecision({ hands: 3, decisions: [] }, stat),
    };
    savePersisted(saved);
    expect(loadPersisted()).toEqual(saved);
  });

  it('falls back on missing, corrupt or invalid data', () => {
    expect(loadPersisted()).toEqual(defaults);
    localStorage.setItem(STORAGE_KEY, '{oops');
    expect(loadPersisted()).toEqual(defaults);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: { drill: 'nope', autoAdvanceMs: -1, showStrategy: false, seats: { full: 'UTG' } },
        history: { hands: 'many', decisions: [stat, { grade: 'superb' }] },
      }),
    );
    expect(loadPersisted()).toEqual({
      config: { ...DEFAULT_CONFIG, showStrategy: false },
      history: { hands: 0, decisions: [stat] },
    });
  });

  it('moves old settings to the new play-to default, keeping the rest and regrading', () => {
    localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify({
        config: { drill: 'srp-bb', seat: 'BB', playTo: 'street', autoAdvanceMs: 500, seed: 9 },
        // Marked perfect under the old rule for being the most frequent action.
        history: { hands: 4, decisions: [{ grade: 'perfect', evLoss: 1, evLossPct: 0.2 }] },
      }),
    );
    const loaded = loadPersisted();
    expect(loaded.config).toEqual({
      ...DEFAULT_CONFIG,
      drill: 'srp-bb',
      seats: { ...DEFAULT_CONFIG.seats, full: 'BB' },
      autoAdvanceMs: 500,
      seed: 9,
    });
    expect(loaded.history).toEqual({
      hands: 4,
      decisions: [{ grade: 'blunder', evLoss: 1, evLossPct: 0.2 }],
    });
    // Once saved, an explicit "end of street" sticks.
    savePersisted({ ...loaded, config: { ...loaded.config, playTo: 'street' } });
    expect(loadPersisted().config.playTo).toBe('street');
  });

  it('drops the oldest decisions past the cap', () => {
    const full = { hands: 1, decisions: Array.from({ length: MAX_DECISIONS }, () => stat) };
    const next = addDecision(full, { ...stat, grade: 'blunder' });
    expect(next.decisions).toHaveLength(MAX_DECISIONS);
    expect(next.decisions.at(-1)?.grade).toBe('blunder');
  });

  it('summarizes a history', () => {
    expect(summarize(EMPTY_HISTORY)).toMatchObject({ decisions: 0, avgEvLoss: 0, accuracy: 0 });
    const summary = summarize({
      hands: 2,
      decisions: [
        { grade: 'perfect', evLoss: 0, evLossPct: 0 },
        stat,
        { grade: 'blunder', evLoss: 1, evLossPct: 0.2 },
        { grade: 'mistake', evLoss: 0.4, evLossPct: 0.1 },
      ],
    });
    expect(summary).toMatchObject({ hands: 2, decisions: 4, accuracy: 0.5 });
    expect(summary.avgEvLoss).toBeCloseTo(0.4);
    expect(summary.avgEvLossPct).toBeCloseTo(0.076);
    expect(summary.grades).toMatchObject({ perfect: 1, good: 1, blunder: 1, inaccuracy: 0 });
  });
});
