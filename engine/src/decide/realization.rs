use super::*;

pub struct Realization { /* tables of SPEC_D 4.2 */ }
impl Realization {
    pub fn identity() -> Realization { todo!() }                                    // stub: R = 1 everywhere
    pub fn load(json: &str) -> Result<Realization, String> { todo!() }              // stub
    /// leaf_street: Flop or Turn (the street the hand is about to see).
    pub fn factor(&self, leaf_street: Street, hand: usize, seat: Seat, spr: f64, a: Archetype) -> f32 { todo!() }  // stub
}
