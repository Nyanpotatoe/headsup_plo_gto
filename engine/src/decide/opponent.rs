use super::*;

pub struct ProfileModel {
    pub profile: Profile,
}

pub fn load_presets(json: &str) -> Result<[(Archetype, Profile); 5], String> {
    todo!()
}

pub fn preflop_ranking(eq_random_by_class: &[f64], classes: &crate::canon::Classes) -> PreflopRanking {
    todo!()
}

impl OpponentModel for ProfileModel {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        todo!()
    }
    fn profile_hash(&self) -> u64 {
        todo!()
    }
}
