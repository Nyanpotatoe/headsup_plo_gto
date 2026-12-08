import type { Grade } from '@/ui';
import { DEFAULT_CONFIG, DRILLS } from './drills';
import type { DrillConfig, DrillId, SeatChoice } from './drills';
import { GRADES, gradeFor } from './grading';

export const STORAGE_KEY = 'hupl:practice:v2';
/** Read once, when there is no current entry. */
export const LEGACY_KEY = 'hupl:practice:v1';

/** Oldest decisions are dropped beyond this, which keeps the entry well inside storage quotas. */
export const MAX_DECISIONS = 20_000;

export interface DecisionStat {
  grade: Grade;
  evLoss: number;
  evLossPct: number;
}

export interface History {
  /** Hands played to their end. */
  hands: number;
  decisions: readonly DecisionStat[];
}

export const EMPTY_HISTORY: History = { hands: 0, decisions: [] };

export interface Persisted {
  config: DrillConfig;
  history: History;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

function isStat(x: unknown): x is DecisionStat {
  return (
    isRecord(x) &&
    GRADES.includes(x.grade as Grade) &&
    Number.isFinite(x.evLoss) &&
    Number.isFinite(x.evLossPct)
  );
}

const isSeat = (v: unknown): v is SeatChoice => v === 'SB' || v === 'BB' || v === 'random';

function readSeats(x: unknown): DrillConfig['seats'] {
  const saved = isRecord(x) ? x : {};
  const entries = DRILLS.map(({ id }): [DrillId, SeatChoice] => {
    const seat = saved[id];
    return [id, isSeat(seat) ? seat : DEFAULT_CONFIG.seats[id]];
  });
  return Object.fromEntries(entries) as Record<DrillId, SeatChoice>;
}

function readConfig(x: unknown): DrillConfig {
  const saved = isRecord(x) ? x : {};
  const pick = <K extends keyof DrillConfig>(key: K, valid: (v: unknown) => boolean) =>
    valid(saved[key]) ? (saved[key] as DrillConfig[K]) : DEFAULT_CONFIG[key];
  return {
    drill: pick('drill', (v) => DRILLS.some((d) => d.id === v)),
    seats: readSeats(saved.seats),
    playTo: pick('playTo', (v) => v === 'street' || v === 'hand'),
    autoAdvanceMs: pick('autoAdvanceMs', (v) => typeof v === 'number' && v >= 0),
    showStrategy: pick('showStrategy', (v) => typeof v === 'boolean'),
    animation: pick('animation', (v) => v === 'normal' || v === 'fast' || v === 'off'),
    seed: pick('seed', (v) => v === null || Number.isSafeInteger(v)),
  };
}

function readHistory(x: unknown): History {
  if (!isRecord(x) || !Array.isArray(x.decisions)) return EMPTY_HISTORY;
  const hands = Number.isSafeInteger(x.hands) ? (x.hands as number) : 0;
  return { hands, decisions: x.decisions.filter(isStat) };
}

/**
 * Version 1 saved every setting, defaults included, so its "end of street" cannot be told from a
 * choice and moves to the new default. Its one seat setting belonged to the full hand, and its
 * grades are redone, as taking the most frequent action no longer counts as perfect.
 */
function migrateV1(root: Record<string, unknown>): Persisted {
  const old = isRecord(root.config) ? root.config : {};
  const config = readConfig({ ...old, playTo: DEFAULT_CONFIG.playTo, seats: { full: old.seat } });
  const { hands, decisions } = readHistory(root.history);
  const regraded = decisions.map((d) => ({ ...d, grade: gradeFor(d.evLoss, d.evLossPct) }));
  return { config, history: { hands, decisions: regraded } };
}

/** The parsed entry under `key`; null if it is missing or unreadable, or storage is unavailable. */
function readEntry(key: string): Record<string, unknown> | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return isRecord(saved) ? saved : null;
  } catch {
    // A corrupt entry is as good as none.
    return null;
  }
}

/** Anything missing or unreadable falls back to its default. */
export function loadPersisted(): Persisted {
  const current = readEntry(STORAGE_KEY);
  if (!current) {
    const legacy = readEntry(LEGACY_KEY);
    if (legacy) return migrateV1(legacy);
  }
  return { config: readConfig(current?.config), history: readHistory(current?.history) };
}

export function savePersisted({ config, history }: Persisted): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ config, history }));
  } catch {
    // Practice keeps working without persistence (private mode, full quota).
  }
}

export const addDecision = (history: History, stat: DecisionStat): History => ({
  ...history,
  decisions: [...history.decisions, stat].slice(-MAX_DECISIONS),
});

export interface SessionSummary {
  hands: number;
  decisions: number;
  avgEvLoss: number;
  avgEvLossPct: number;
  /** Share of decisions graded perfect or good. */
  accuracy: number;
  grades: Readonly<Record<Grade, number>>;
}

export function summarize({ hands, decisions }: History): SessionSummary {
  const grades = { perfect: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  let evLoss = 0;
  let evLossPct = 0;
  for (const d of decisions) {
    grades[d.grade]++;
    evLoss += d.evLoss;
    evLossPct += d.evLossPct;
  }
  const n = decisions.length || 1;
  return {
    hands,
    decisions: decisions.length,
    avgEvLoss: evLoss / n,
    avgEvLossPct: evLossPct / n,
    accuracy: (grades.perfect + grades.good) / n,
    grades,
  };
}
