//! PLO4 engine. See SPEC.md. Cards are 0..51: rank = card >> 2 (0..12 for 2..A), suit = card & 3.

pub mod canon;
pub mod eval;
pub mod features;
pub mod pairtable;
pub mod range;
pub mod rng;
pub mod nuts;
pub mod sweep;

/// Opponent weight relative to one hero hand on one complete board.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Tally {
    pub below: f64,
    pub tied: f64,
    pub total: f64,
}

impl Tally {
    pub fn equity(&self) -> f64 {
        (self.below + 0.5 * self.tied) / self.total
    }
}
pub mod equity_stats;
pub mod nuts_stats;
pub mod stats;
pub mod table;
pub mod api;
pub mod runout;
pub mod decide;
