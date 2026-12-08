//! Result types for the offline statistical columns (SPEC 3.5).

/// Tier sizes for eq_vs_T05 .. eq_vs_T75, as fractions of all 270,725 hands.
pub const TIERS: [f64; 6] = [0.05, 0.10, 0.20, 0.35, 0.50, 0.75];

/// Board `k` belongs to standard-error batch `k % BATCHES`.
pub const BATCHES: usize = 20;

/// All Vecs are indexed by class_id (length `canon::CLASSES`). SE values are standard errors in
/// probability units (0.001 = 0.1 pp).
pub struct EquityStats {
    pub boards: u64,
    pub eq_random: Vec<f64>,
    pub tiers: Vec<[f64; 6]>,
    pub se_random: Vec<f64>,
    pub se_tiers: Vec<[f64; 6]>,
}

/// All Vecs are indexed by class_id. `by_cat` order: [straight, flush, full house or better
/// (including quads and straight flush), trips or lower]; the four sum to `p_nuts`.
pub struct NutsStats {
    pub boards: u64,
    pub p_nuts: Vec<f64>,
    pub by_cat: Vec<[f64; 4]>,
    pub se: Vec<f64>,
}
