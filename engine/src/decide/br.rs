use super::{realization::Realization, *};

#[derive(Clone, Debug)]
pub struct Sampling {
    /// Rivers sampled when a river is dealt inside a pass (turn root and flop lookahead); 48 = all.
    pub rivers: usize,
    /// Rivers sampled per turn card for equity leaves at the end of a flop street (SPEC_D 3.6).
    pub leaf_rivers_per_turn: usize,
    /// Lookahead streets use the reduced tree (bets 66% and pot, at most one pot raise) instead of
    /// the app tree (SPEC_D 3.6); the queried street always uses the app tree.
    pub reduced_lookahead: bool,
    /// Subtrees whose opponent reach mass is below this share of the root mass are valued 0.
    pub prune_mass: f64,
    pub seed: u64,
}

impl Sampling {
    /// The chosen plan of SPEC_D 3.6 for a queried street: river exact; turn all 48 rivers with the
    /// reduced river tree; flop 2 rivers per turn card for the equity leaves with 0.5% pruning;
    /// preflop unused.
    pub fn plan(street: Street, seed: u64) -> Sampling { todo!() }   // stub
}

#[derive(Clone, Debug)]
pub struct BrConfig {
    pub exploiting: Seat,
    pub threads: usize,
    pub sampling: Sampling,
    pub want_equity: bool,
    pub want_opponent_evs: bool,
}

/// Result for one node: live hands only, all arrays in hand-index order (SPEC_D 5.1).
#[derive(Clone, Debug)]
pub struct NodeResult {
    pub path: Vec<String>,
    pub actions: Vec<String>,          // action ids in tree order
    pub acting: Seat,
    pub hands: Vec<u32>,
    pub reach: Vec<f32>,
    pub freqs: Vec<f32>,               // hands.len() * actions.len(), hand-major
    pub evs: Vec<f32>,                 // same layout, bb
    pub equity: Vec<f32>,              // NaN when not requested
    pub other_hands: Vec<u32>,
    pub other_reach: Vec<f32>,
    pub summary_ev: f64,
    pub total_combos: f64,
    pub se_root: f64,
    pub quality: u8,                   // 0 exact, 1 sampled lookahead, 2 depth-limited
}

/// One pass from the entry node of `path`'s street (or the preflop root); returns every betting
/// node of that street, the queried node included. Ancestor passes run first when `parents` does
/// not hold them. `cancel` is checked between tasks; `progress` is called as tasks finish.
pub fn solve_street(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    parents: &dyn Fn(&[String]) -> Option<std::sync::Arc<NodeResult>>,
    cancel: &std::sync::atomic::AtomicBool,
    progress: &(dyn Fn(f32) + Sync),                                   // share of the pass done, 0..1
) -> Result<Vec<NodeResult>, String> { todo!() }                       // stub

/// Value of a fixed hero strategy at a node, same output shape (SPEC_D 6, test 2).
pub fn evaluate_fixed(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    hero: &dyn HeroPolicy,
    config: &BrConfig,
) -> Result<NodeResult, String> { todo!() }                           // stub
