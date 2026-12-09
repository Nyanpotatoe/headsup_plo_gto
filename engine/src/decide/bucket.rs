use super::*;

/// Per-node bucket values for every hand (SPEC_D 2.3).
pub struct NodeBuckets { pub strength_pct: Vec<f32>, pub draw: Vec<f32> }   // HANDS entries each

/// Per-board structures; build once per board, reuse across nodes.
pub struct BoardBuckets { /* strengths, sorted order, draw masks */ }
impl BoardBuckets {
    pub fn new(eval: &crate::eval::Evaluator, board: &[u8]) -> BoardBuckets { todo!() }      // stub
    /// Weighted percentile of each hand inside `reach`; draw values copied through.
    pub fn percentiles(&self, reach: &[f32], out: &mut NodeBuckets) { todo!() }                // stub
}
