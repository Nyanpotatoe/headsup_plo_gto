#![allow(unused_variables, unused_imports, dead_code)] // stubs until the build plans fill them in
//! Layer D: opponent model, game tree, best response. See SPEC_D.md.

pub mod bucket;
pub mod br;
pub mod opponent;
pub mod realization;
pub mod tree;

use crate::canon::HANDS;

pub const NUM_PARAMS: usize = 32;
pub const PARAM_NAMES: [&str; NUM_PARAMS] = [
    "pre_open",
    "pre_limp",
    "pre_vs_limp_raise",
    "pre_defend",
    "pre_3bet",
    "pre_cont_3bet",
    "pre_4bet",
    "pre_cont_4bet",
    "pre_5bet",
    "pre_cont_5bet",
    "flop_value_bet",
    "flop_bluff_bet",
    "flop_check_raise",
    "flop_raise_vs_bet",
    "flop_fold_to_bet",
    "flop_fold_to_raise",
    "turn_value_bet",
    "turn_bluff_bet",
    "turn_check_raise",
    "turn_raise_vs_bet",
    "turn_fold_to_bet",
    "turn_fold_to_raise",
    "river_value_bet",
    "river_bluff_bet",
    "river_check_raise",
    "river_raise_vs_bet",
    "river_fold_to_bet",
    "river_fold_to_raise",
    "size_sens",
    "size_bias",
    "reraise",
    "commit_spr",
];
/// Index of each parameter in `Profile::params` (same order as `PARAM_NAMES`).
pub mod param {
    pub const PRE_OPEN: usize = 0;
    pub const PRE_LIMP: usize = 1;
    pub const PRE_VS_LIMP_RAISE: usize = 2;
    pub const PRE_DEFEND: usize = 3;
    pub const PRE_3BET: usize = 4;
    pub const PRE_CONT_3BET: usize = 5;
    pub const PRE_4BET: usize = 6;
    pub const PRE_CONT_4BET: usize = 7;
    pub const PRE_5BET: usize = 8;
    pub const PRE_CONT_5BET: usize = 9;
    pub const FLOP_VALUE_BET: usize = 10;
    pub const FLOP_BLUFF_BET: usize = 11;
    pub const FLOP_CHECK_RAISE: usize = 12;
    pub const FLOP_RAISE_VS_BET: usize = 13;
    pub const FLOP_FOLD_TO_BET: usize = 14;
    pub const FLOP_FOLD_TO_RAISE: usize = 15;
    pub const TURN_VALUE_BET: usize = 16;
    pub const TURN_BLUFF_BET: usize = 17;
    pub const TURN_CHECK_RAISE: usize = 18;
    pub const TURN_RAISE_VS_BET: usize = 19;
    pub const TURN_FOLD_TO_BET: usize = 20;
    pub const TURN_FOLD_TO_RAISE: usize = 21;
    pub const RIVER_VALUE_BET: usize = 22;
    pub const RIVER_BLUFF_BET: usize = 23;
    pub const RIVER_CHECK_RAISE: usize = 24;
    pub const RIVER_RAISE_VS_BET: usize = 25;
    pub const RIVER_FOLD_TO_BET: usize = 26;
    pub const RIVER_FOLD_TO_RAISE: usize = 27;
    pub const SIZE_SENS: usize = 28;
    pub const SIZE_BIAS: usize = 29;
    pub const RERAISE: usize = 30;
    pub const COMMIT_SPR: usize = 31;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Seat { Sb, Bb }
impl Seat {
    pub fn other(self) -> Seat { match self { Seat::Sb => Seat::Bb, Seat::Bb => Seat::Sb } }
    pub fn index(self) -> usize { match self { Seat::Sb => 0, Seat::Bb => 1 } }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Street { Preflop, Flop, Turn, River }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Archetype { Nit, Tag, Lag, Station, Maniac }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActionKind { Fold, Check, Call, Bet, Raise, Allin }

/// Mirrors `Action` in src/solutions/types.ts (no label).
#[derive(Clone, Debug, PartialEq)]
pub struct Action {
    pub id: String,
    pub kind: ActionKind,
    /// Total chips the actor has committed on this street after the action, bb.
    pub amount: f64,
    pub size_frac: Option<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Terminal { Fold { winner: Seat }, Showdown }

/// Mirrors `NodeState` in src/solutions/types.ts. Arrays are indexed by `Seat::index()`.
#[derive(Clone, Debug, PartialEq)]
pub struct NodeState {
    pub spot_id: String,
    pub path: Vec<String>,
    pub street: Street,
    pub board: Vec<u8>,
    pub pot: f64,
    pub stacks: [f64; 2],
    pub committed: [f64; 2],
    pub to_act: Option<Seat>,
    pub awaiting_board: bool,
    pub terminal: Option<Terminal>,
    pub actions: Vec<Action>,
}

/// Mirrors `SizingConfig` and `SpotConfig`.
#[derive(Clone, Debug, PartialEq)]
pub struct Sizing {
    pub preflop_raise_fracs: Vec<f64>,
    pub max_preflop_raises: u32,
    pub postflop_bet_fracs: Vec<f64>,
    pub postflop_raise_fracs: Vec<f64>,
    pub max_postflop_raises: u32,
}
#[derive(Clone, Debug, PartialEq)]
pub struct SpotConfig { pub id: String, pub stack_bb: f64, pub sb: f64, pub bb: f64, pub sizing: Sizing }

/// Opponent parameters, order of `PARAM_NAMES`. Plain data.
#[derive(Clone, Debug, PartialEq)]
pub struct Profile { pub params: [f32; NUM_PARAMS] }
impl Profile {
    /// Exactly `NUM_PARAMS` finite values inside the ranges of SPEC_D 2.2.
    pub fn from_slice(values: &[f32]) -> Result<Profile, String> { todo!() }   // stub
    /// The five presets of engine/data/profiles.json.
    pub fn preset(a: Archetype) -> Profile { todo!() }                          // stub
    /// FNV-1a 64 of b"hupl-profile-v1" then each param's f32 bits, little-endian, -0.0 as 0.0.
    pub fn hash(&self) -> u64 { todo!() }                                       // stub
}

/// What the policy may read about a node.
pub struct NodeView<'a> {
    pub street: Street,
    pub board: &'a [u8],
    pub actor: Seat,
    pub pot: f64,
    pub to_call: f64,
    pub stack_behind: f64,
    pub opp_stack_behind: f64,
    /// Aggressive actions so far on this street; a postflop opening bet counts 1.
    pub raises_this_street: u32,
    /// Preflop: the SB limped (called the big blind).
    pub limped: bool,
    pub actor_checked_this_street: bool,
    /// Legal actions of the actor, in tree order.
    pub actions: &'a [Action],
}

/// Preflop ranking of every hand: cumulative share interval of its class in the eq_random order.
/// `top(f)(h) = clamp((f - lo[h]) / (hi[h] - lo[h]), 0, 1)`.
pub struct PreflopRanking { pub lo: Vec<f32>, pub hi: Vec<f32> }

pub struct PolicyCtx<'a> {
    pub view: NodeView<'a>,
    /// The acting seat's reach at this node, `HANDS` entries.
    pub reach: &'a [f32],
    /// Postflop only.
    pub buckets: Option<&'a bucket::NodeBuckets>,
    pub ranking: &'a PreflopRanking,
}

pub trait OpponentModel: Send + Sync {
    /// For every action index `a` of `ctx.view.actions` and every hand `h` with `reach[h] > 0`, writes
    /// `p(a | h)` to `out[a * HANDS + h]`; entries of hands with no reach may be left unspecified.
    /// For each live hand the probabilities over the actions sum to 1.
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]);
    fn profile_hash(&self) -> u64;
}

/// A fixed hero strategy, for evaluating alternatives to the best response (SPEC_D 6).
pub trait HeroPolicy: Send + Sync {
    /// Same layout as `OpponentModel::policy`, for hero's hands.
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]);
}
