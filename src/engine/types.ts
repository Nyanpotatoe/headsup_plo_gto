/*
 * Types shared by the engine client and the engine UI.
 * Field names mirror the Rust structs in engine/src/api.rs and runout.rs, in camelCase.
 */
import type { Board, Hand } from '@/core';

/** Index order of every 9-entry category array (engine `eval::category`). */
export const HAND_CATEGORIES = [
  'high-card',
  'pair',
  'two-pair',
  'trips',
  'straight',
  'flush',
  'full-house',
  'quads',
  'straight-flush',
] as const;

/** Order of `PreflopStats.pNutsByCat`. */
export const NUT_CATEGORIES = [
  'straight',
  'flush',
  'full-house-or-better',
  'trips-or-lower',
] as const;

/** Order of `PreflopStats.tiers`: equity vs the top 5, 10, 20, 35, 50, 75% of hands. */
export const TIER_FRACTIONS = [0.05, 0.1, 0.2, 0.35, 0.5, 0.75] as const;

export interface EngineInfo {
  schemaVersion: number;
  rows: number;
  seed: number;
  equityBoards: number;
  nutsBoards: number;
}

export interface PreflopStats {
  classId: number;
  multiplicity: number;
  eqRandom: number;
  tiers: readonly number[]; // 6, TIER_FRACTIONS order
  pNuts: number;
  pNutsByCat: readonly number[]; // 4, NUT_CATEGORIES order
}

export interface RunoutFeatures {
  runouts: number;
  eqNow: number;
  eqDeciles: readonly number[]; // 9: p10..p90
  eqVariance: number;
  pNuts: number;
  pCat: readonly number[]; // 9, HAND_CATEGORIES order
  eqGivenCat: readonly (number | null)[]; // 9; null when the category never occurs
  pNutsByCat: readonly number[]; // 9
  curStrengthPct: number | null; // flop and turn only
  nOutsNut: number | null; // turn only
  nOutsStrong: number | null; // turn only
  blockerDeltaEq: number;
}

export type Analysis =
  | { kind: 'preflop'; eqNow: number; boards: number }
  | { kind: 'postflop'; features: RunoutFeatures };

export interface AnalyzeRequest {
  hero: Hand;
  board: Board;
  /** Opponent weights, 270,725 entries indexed by combo id (src/solutions/combos.ts). */
  opponent: Float32Array;
}

export interface EngineClient {
  available: boolean;
  info(): Promise<EngineInfo>;
  preflop(hand: Hand): Promise<PreflopStats>;
  analyze(request: AnalyzeRequest): Promise<Analysis>;
  topRange(fraction: number): Promise<Float32Array>;
  /** Layer D best response at a node (SPEC_D 5). `signal` cancels the engine job. */
  decide(request: DecideRequest, signal?: AbortSignal): Promise<DecideResult>;
}

const unavailable = (): Promise<never> =>
  Promise.reject(new Error('Engine numbers are available in the desktop app.'));

/** Used in the browser build and as the context default. */
export const engineUnavailable: EngineClient = {
  available: false,
  info: unavailable,
  preflop: unavailable,
  analyze: unavailable,
  topRange: unavailable,
  decide: unavailable,
};

// ---- Opponent profile (SPEC_D 2) ----
export type Archetype = 'nit' | 'tag' | 'lag' | 'station' | 'maniac';
export const ARCHETYPES: readonly Archetype[] = ['nit', 'tag', 'lag', 'station', 'maniac'];
export const ARCHETYPE_LABELS: Readonly<Record<Archetype, string>> = {
  nit: 'Nit',
  tag: 'TAG',
  lag: 'LAG',
  station: 'Calling station',
  maniac: 'Maniac',
};

export const PARAM_IDS = [
  'preOpen',
  'preLimp',
  'preVsLimpRaise',
  'preDefend',
  'pre3bet',
  'preCont3bet',
  'pre4bet',
  'preCont4bet',
  'pre5bet',
  'preCont5bet',
  'flopValueBet',
  'flopBluffBet',
  'flopCheckRaise',
  'flopRaiseVsBet',
  'flopFoldToBet',
  'flopFoldToRaise',
  'turnValueBet',
  'turnBluffBet',
  'turnCheckRaise',
  'turnRaiseVsBet',
  'turnFoldToBet',
  'turnFoldToRaise',
  'riverValueBet',
  'riverBluffBet',
  'riverCheckRaise',
  'riverRaiseVsBet',
  'riverFoldToBet',
  'riverFoldToRaise',
  'sizeSens',
  'sizeBias',
  'reraise',
  'commitSpr',
] as const;
export type ParamId = (typeof PARAM_IDS)[number];

export type ParamGroup = 'preflop' | 'flop' | 'turn' | 'river' | 'general';
export interface ProfileParamDef {
  id: ParamId;
  group: ParamGroup;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: 'share' | 'ratio' | 'pots';
  help: string;
}

export const PROFILE_PARAMS: readonly ProfileParamDef[] = [
  {
    id: 'preOpen',
    group: 'preflop',
    label: 'SB raises first in',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of all hands the small blind raises with when first to act.',
  },
  {
    id: 'preLimp',
    group: 'preflop',
    label: 'SB limps',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Next share of hands, below the raising range, that the small blind limps.',
  },
  {
    id: 'preVsLimpRaise',
    group: 'preflop',
    label: 'BB raises vs limp',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the big blind raises when the small blind limps.',
  },
  {
    id: 'preDefend',
    group: 'preflop',
    label: 'BB defends vs open',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the big blind continues with (call or 3-bet) against an open.',
  },
  {
    id: 'pre3bet',
    group: 'preflop',
    label: 'BB 3-bets',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the big blind 3-bets (inside its defending range).',
  },
  {
    id: 'preCont3bet',
    group: 'preflop',
    label: 'SB continues vs 3-bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the small blind continues with against a 3-bet.',
  },
  {
    id: 'pre4bet',
    group: 'preflop',
    label: 'SB 4-bets',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the small blind 4-bets (inside its continuing range).',
  },
  {
    id: 'preCont4bet',
    group: 'preflop',
    label: 'BB continues vs 4-bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the big blind continues with against a 4-bet.',
  },
  {
    id: 'pre5bet',
    group: 'preflop',
    label: 'BB 5-bets',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the big blind 5-bets all-in (inside its continuing range).',
  },
  {
    id: 'preCont5bet',
    group: 'preflop',
    label: 'SB calls a 5-bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of hands the small blind calls an all-in 5-bet with.',
  },
  {
    id: 'flopValueBet',
    group: 'flop',
    label: 'Bets for value',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range, by made-hand strength, that bets when checked to.',
  },
  {
    id: 'flopBluffBet',
    group: 'flop',
    label: 'Bluffs',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range that bets as a bluff, taken from the weakest hands and the best draws.',
  },
  {
    id: 'flopCheckRaise',
    group: 'flop',
    label: 'Check-raises',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range (strong hands and draws) that raises after checking and facing a bet.',
  },
  {
    id: 'flopRaiseVsBet',
    group: 'flop',
    label: 'Raises a bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range that raises a bet when it was not the one to check first.',
  },
  {
    id: 'flopFoldToBet',
    group: 'flop',
    label: 'Folds to a pot-size bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range, weakest first, that folds to a pot-size bet; smaller bets fold less (see Size sensitivity).',
  },
  {
    id: 'flopFoldToRaise',
    group: 'flop',
    label: 'Folds to a raise',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range, weakest first, that folds when its bet or raise is raised.',
  },
  {
    id: 'turnValueBet',
    group: 'turn',
    label: 'Bets for value',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range, by made-hand strength, that bets when checked to.',
  },
  {
    id: 'turnBluffBet',
    group: 'turn',
    label: 'Bluffs',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range that bets as a bluff, taken from the weakest hands and the best draws.',
  },
  {
    id: 'turnCheckRaise',
    group: 'turn',
    label: 'Check-raises',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range (strong hands and draws) that raises after checking and facing a bet.',
  },
  {
    id: 'turnRaiseVsBet',
    group: 'turn',
    label: 'Raises a bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range that raises a bet when it was not the one to check first.',
  },
  {
    id: 'turnFoldToBet',
    group: 'turn',
    label: 'Folds to a pot-size bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range, weakest first, that folds to a pot-size bet; smaller bets fold less (see Size sensitivity).',
  },
  {
    id: 'turnFoldToRaise',
    group: 'turn',
    label: 'Folds to a raise',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range, weakest first, that folds when its bet or raise is raised.',
  },
  {
    id: 'riverValueBet',
    group: 'river',
    label: 'Bets for value',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range, by made-hand strength, that bets when checked to.',
  },
  {
    id: 'riverBluffBet',
    group: 'river',
    label: 'Bluffs',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range that bets as a bluff, taken from the weakest hands and the best draws.',
  },
  {
    id: 'riverCheckRaise',
    group: 'river',
    label: 'Check-raises',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range (strong hands and draws) that raises after checking and facing a bet.',
  },
  {
    id: 'riverRaiseVsBet',
    group: 'river',
    label: 'Raises a bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range that raises a bet when it was not the one to check first.',
  },
  {
    id: 'riverFoldToBet',
    group: 'river',
    label: 'Folds to a pot-size bet',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range, weakest first, that folds to a pot-size bet; smaller bets fold less (see Size sensitivity).',
  },
  {
    id: 'riverFoldToRaise',
    group: 'river',
    label: 'Folds to a raise',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Share of the range, weakest first, that folds when its bet or raise is raised.',
  },
  {
    id: 'sizeSens',
    group: 'general',
    label: 'Size sensitivity',
    min: 0,
    max: 2,
    step: 0.05,
    unit: 'ratio',
    help: 'How strongly fold frequency follows the pot odds of the bet: 0 ignores size, 1 is proportional.',
  },
  {
    id: 'sizeBias',
    group: 'general',
    label: 'Bet size bias',
    min: -1,
    max: 1,
    step: 0.05,
    unit: 'ratio',
    help: 'Negative favours the smallest bet sizes, positive the largest (all-in counts as the largest).',
  },
  {
    id: 'reraise',
    group: 'general',
    label: 'Re-raise share',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 'share',
    help: 'Top share of the range that re-raises when its bet is raised, if a re-raise is legal.',
  },
  {
    id: 'commitSpr',
    group: 'general',
    label: 'Commit threshold (SPR)',
    min: 0,
    max: 3,
    step: 0.05,
    unit: 'pots',
    help: 'When a call leaves at most this many pots behind, fold frequencies are halved (pot committed).',
  },
];

const preset = (archetype: Archetype, values: readonly number[]): OpponentProfile => ({
  archetype,
  params: Object.fromEntries(PARAM_IDS.map((id, i) => [id, values[i] as number])) as Record<
    ParamId,
    number
  >,
});

/** Every value is an assumption (SPEC_D section 2.5), not data. Order of values = PARAM_IDS. */
export const PRESET_PROFILES: Readonly<Record<Archetype, OpponentProfile>> = {
  nit: preset(
    'nit',
    [
      0.55, 0, 0.2, 0.45, 0.08, 0.12, 0.04, 0.06, 0.02, 0.03, 0.25, 0.04, 0.04, 0.04, 0.55, 0.7,
      0.22, 0.03, 0.05, 0.04, 0.6, 0.75, 0.18, 0.02, 0.05, 0.04, 0.65, 0.8, 1, -0.5, 0.03, 1,
    ],
  ),
  tag: preset(
    'tag',
    [
      0.8, 0, 0.45, 0.65, 0.14, 0.3, 0.07, 0.14, 0.035, 0.07, 0.4, 0.15, 0.08, 0.08, 0.4, 0.55,
      0.35, 0.12, 0.08, 0.08, 0.45, 0.6, 0.3, 0.1, 0.07, 0.07, 0.5, 0.65, 0.8, 0, 0.05, 1,
    ],
  ),
  lag: preset(
    'lag',
    [
      1, 0, 0.6, 0.8, 0.25, 0.45, 0.12, 0.22, 0.06, 0.12, 0.45, 0.28, 0.15, 0.14, 0.3, 0.4, 0.4,
      0.25, 0.14, 0.13, 0.35, 0.45, 0.35, 0.2, 0.12, 0.12, 0.4, 0.5, 0.6, 0.3, 0.1, 1,
    ],
  ),
  station: preset(
    'station',
    [
      0.6, 0.4, 0.1, 0.85, 0.05, 0.5, 0.03, 0.3, 0.02, 0.2, 0.12, 0.02, 0.02, 0.02, 0.12, 0.25, 0.1,
      0.02, 0.02, 0.02, 0.15, 0.3, 0.08, 0.01, 0.02, 0.02, 0.18, 0.35, 0.3, 0, 0.01, 1.5,
    ],
  ),
  maniac: preset(
    'maniac',
    [
      1, 0, 0.75, 0.9, 0.4, 0.6, 0.25, 0.4, 0.15, 0.3, 0.55, 0.45, 0.25, 0.28, 0.2, 0.3, 0.5, 0.4,
      0.22, 0.25, 0.22, 0.3, 0.45, 0.35, 0.2, 0.22, 0.25, 0.3, 0.4, 0.7, 0.2, 0.5,
    ],
  ),
};

export interface OpponentProfile {
  archetype: Archetype;
  /** Every value in the range of its `PROFILE_PARAMS` entry; order of `PARAM_IDS` is the wire order. */
  params: Readonly<Record<ParamId, number>>;
}

// ---- Decide (SPEC_D 5) ----
export type Seat = 'SB' | 'BB';

export interface DecideRequest {
  spotId: string;
  path: readonly string[];
  exploitingSeat: Seat;
  profile: OpponentProfile;
  wantEquity?: boolean;
  /** Pass 2 at opponent nodes (SPEC_D 3.5): without it their `evs` are NaN, and they answer at once. */
  wantOpponentEvs?: boolean;
  /** Run the street's best-response pass even at an opponent node (prefetch for the hero nodes after it). */
  solveStreet?: boolean;
  /** Practice: this combo id keeps its reach through every hero action on the path (SPEC_D 0). */
  pinHand?: number;
  /** Share of the job done, 0..1, polled while it runs. */
  onProgress?: (progress: number) => void;
}

/** 0 exact, 1 sampled lookahead, 2 depth-limited (equity leaves scaled by realisation factors). */
export type DecideQuality = 0 | 1 | 2;

export interface DecideResult {
  quality: DecideQuality;
  summaryEv: number; // bb
  totalCombos: number;
  seRoot: number; // bb, 0 when exact
  actions: number; // A, the length of the node's action list
  acting: {
    index: Uint32Array; // combo ids (src/solutions/combos.ts)
    reach: Float32Array;
    freqs: Float32Array; // hand-major, index * actions + a
    evs: Float32Array; // bb, same layout
    equity: Float32Array; // NaN when not requested
  };
  other: { index: Uint32Array; reach: Float32Array };
}
