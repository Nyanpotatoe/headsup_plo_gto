use super::*;

pub struct ProfileModel {
    pub profile: Profile,
}

const PRESETS_JSON: &str = include_str!("../../data/profiles.json");
const PRESET_KEYS: [(&str, Archetype); 5] = [
    ("nit", Archetype::Nit),
    ("tag", Archetype::Tag),
    ("lag", Archetype::Lag),
    ("station", Archetype::Station),
    ("maniac", Archetype::Maniac),
];

/// Inclusive range of each parameter (SPEC_D 2.2).
fn param_range(i: usize) -> (f32, f32) {
    match i {
        param::SIZE_SENS => (0.0, 2.0),
        param::SIZE_BIAS => (-1.0, 1.0),
        param::COMMIT_SPR => (0.0, 3.0),
        _ => (0.0, 1.0),
    }
}

pub(super) fn profile_from_slice(values: &[f32]) -> Result<Profile, String> {
    if values.len() != NUM_PARAMS {
        return Err(format!("profile needs {NUM_PARAMS} values, got {}", values.len()));
    }
    let mut params = [0f32; NUM_PARAMS];
    for (i, &v) in values.iter().enumerate() {
        let (lo, hi) = param_range(i);
        if !v.is_finite() || v < lo || v > hi {
            return Err(format!("{} must be in [{lo}, {hi}], got {v}", PARAM_NAMES[i]));
        }
        params[i] = v;
    }
    Ok(Profile { params })
}

pub(super) fn profile_preset(a: Archetype) -> Profile {
    let all = load_presets(PRESETS_JSON).expect("profiles.json is valid");
    all.into_iter().find(|(k, _)| *k == a).expect("every archetype has a preset").1
}

pub(super) fn profile_hash(p: &Profile) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    let mut feed = |b: u8| {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x100000001b3);
    };
    b"hupl-profile-v1".iter().for_each(|&b| feed(b));
    for &v in &p.params {
        let v = if v == 0.0 { 0.0 } else { v }; // -0.0 -> 0.0
        v.to_bits().to_le_bytes().iter().for_each(|&b| feed(b));
    }
    h
}

/// Reads `{"nit": [32 numbers], "tag": [...], ...}` (the format of engine/data/profiles.json).
pub fn load_presets(json: &str) -> Result<[(Archetype, Profile); 5], String> {
    let mut out = Vec::new();
    for (key, arch) in PRESET_KEYS {
        let tag = format!("\"{key}\"");
        let at = json.find(&tag).ok_or(format!("missing preset {key}"))?;
        let rest = &json[at + tag.len()..];
        let open = rest.find('[').ok_or("expected [")?;
        let close = rest.find(']').ok_or("expected ]")?;
        let values: Result<Vec<f32>, _> = rest[open + 1..close].split(',').map(|t| t.trim().parse::<f32>()).collect();
        out.push((arch, profile_from_slice(&values.map_err(|e| format!("{key}: {e}"))?)?));
    }
    out.try_into().map_err(|_| "five presets".to_string())
}

/// Order the classes by `eq_random` (best first, ties by class id, as `top_range`) and store for every
/// hand the cumulative share interval of its class.
pub fn preflop_ranking(eq_random_by_class: &[f64], classes: &crate::canon::Classes) -> PreflopRanking {
    let n = classes.list.len();
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&a, &b| eq_random_by_class[b].total_cmp(&eq_random_by_class[a]).then(a.cmp(&b)));
    let (mut lo_c, mut hi_c) = (vec![0f32; n], vec![0f32; n]);
    let mut cum = 0u32;
    for c in order {
        lo_c[c] = cum as f32 / HANDS as f32;
        cum += u32::from(classes.list[c].multiplicity);
        hi_c[c] = cum as f32 / HANDS as f32;
    }
    PreflopRanking {
        lo: classes.of_hand.iter().map(|&c| lo_c[c as usize]).collect(),
        hi: classes.of_hand.iter().map(|&c| hi_c[c as usize]).collect(),
    }
}

/// Range update: `reach[h] *= p(action | h)` for the acting player, `policy` being the buffer filled by
/// `OpponentModel::policy`. Does not renormalise; callers that want a normalised range divide by the total.
pub fn update_range(reach: &mut [f32], policy: &[f32], action: usize) {
    for (h, r) in reach.iter_mut().enumerate() {
        *r *= policy[action * HANDS + h];
    }
}

/// The legal actions sorted into the three groups the rules speak about.
struct Acts {
    fold: Option<usize>,
    pass: Option<usize>,
    /// Bets, raises and all-in, in tree order, with their normalised size weights (2.2.2).
    agg: Vec<(usize, f32)>,
}

impl Acts {
    fn new(actions: &[Action], size_bias: f32) -> Acts {
        let mut a = Acts { fold: None, pass: None, agg: Vec::new() };
        for (i, act) in actions.iter().enumerate() {
            match act.kind {
                ActionKind::Fold => a.fold = Some(i),
                ActionKind::Check | ActionKind::Call => a.pass = Some(i),
                _ => a.agg.push((i, 0.0)),
            }
        }
        let n = a.agg.len();
        let w = |i: usize| if n < 2 { 1.0 } else { 1.0 + size_bias * (2.0 * i as f32 / (n - 1) as f32 - 1.0) };
        let total: f32 = (0..n).map(w).sum();
        for (i, e) in a.agg.iter_mut().enumerate() {
            e.1 = w(i) / total;
        }
        a
    }

    /// Writes one hand's probabilities; masses of actions that are not legal fall back to the passive action.
    fn emit(&self, out: &mut [f32], h: usize, mut pf: f32, mut pp: f32, mut pa: f32) {
        if self.fold.is_none() {
            pp += pf;
            pf = 0.0;
        }
        if self.agg.is_empty() {
            pp += pa;
            pa = 0.0;
        }
        match (self.pass, self.fold) {
            (None, Some(_)) => {
                pf += pp;
                pp = 0.0;
            }
            (None, None) => {
                pa += pp;
                pp = 0.0;
            }
            _ => {}
        }
        if let Some(f) = self.fold {
            out[f * HANDS + h] = pf;
        }
        if let Some(p) = self.pass {
            out[p * HANDS + h] = pp;
        }
        for &(i, w) in &self.agg {
            out[i * HANDS + h] = pa * w;
        }
    }
}

const BINS: usize = 2048;

/// `out[h]` = share of hand `h` inside the top (or bottom) `target` weight of `w` ordered by `score`
/// (scores in `[0, smax]`; hands in one bin tie and split the boundary evenly).
fn share_member(score: &[f32], w: &[f32], smax: f32, target: f64, bottom: bool, out: &mut [f32]) {
    let bin = |s: f32| {
        let b = ((s / smax * BINS as f32) as usize).min(BINS - 1);
        if bottom { BINS - 1 - b } else { b }
    };
    let mut hist = vec![0f64; BINS];
    for h in 0..HANDS {
        if w[h] > 0.0 {
            hist[bin(score[h])] += f64::from(w[h]);
        }
    }
    let mut cum = 0.0;
    let mut cut = -1i32; // bins above `cut` are fully in
    let mut frac = 0f32;
    for b in (0..BINS).rev() {
        if cum + hist[b] <= target {
            cum += hist[b];
        } else {
            cut = b as i32;
            frac = ((target - cum) / hist[b]) as f32;
            break;
        }
    }
    for h in 0..HANDS {
        let b = bin(score[h]) as i32;
        out[h] = if b > cut { 1.0 } else if b == cut { frac } else { 0.0 };
    }
}

fn clamp01(x: f32) -> f32 { x.clamp(0.0, 1.0) }

impl ProfileModel {
    fn preflop(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        let (v, p) = (&ctx.view, &self.profile.params);
        let acts = Acts::new(v.actions, p[param::SIZE_BIAS]);
        let (c, r) = if v.actor == Seat::Sb && v.raises_this_street == 0 && !v.limped {
            let open = clamp01(p[param::PRE_OPEN]);
            (open + clamp01(p[param::PRE_LIMP]).min(1.0 - open), open)
        } else if v.limped && v.raises_this_street == 0 {
            (1.0, p[param::PRE_VS_LIMP_RAISE])
        } else {
            match v.raises_this_street + u32::from(v.limped) {
                0 | 1 => (p[param::PRE_DEFEND], p[param::PRE_3BET]),
                2 => (p[param::PRE_CONT_3BET], p[param::PRE_4BET]),
                3 => (p[param::PRE_CONT_4BET], p[param::PRE_5BET]),
                _ => (p[param::PRE_CONT_5BET], 0.0),
            }
        };
        let c = clamp01(c);
        let r = clamp01(r).min(c);
        let top = |f: f32, h: usize| {
            let (lo, hi) = (ctx.ranking.lo[h], ctx.ranking.hi[h]);
            clamp01((f - lo) / (hi - lo))
        };
        for h in 0..HANDS {
            if ctx.reach[h] > 0.0 {
                let (mc, mr) = (top(c, h), top(r, h));
                acts.emit(out, h, 1.0 - mc, mc - mr, mr);
            }
        }
    }

    fn postflop(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        let (v, p) = (&ctx.view, &self.profile.params);
        let b = ctx.buckets.expect("postflop policy needs buckets");
        let base = match v.street {
            Street::Flop => param::FLOP_VALUE_BET,
            Street::Turn => param::TURN_VALUE_BET,
            _ => param::RIVER_VALUE_BET,
        };
        let (value, bluff, check_raise, raise_vs_bet, fold_bet, fold_raise) =
            (p[base], p[base + 1], p[base + 2], p[base + 3], p[base + 4], p[base + 5]);
        let acts = Acts::new(v.actions, p[param::SIZE_BIAS]);
        let reach = ctx.reach;
        let total: f64 = reach.iter().map(|&x| f64::from(x)).sum();
        let can_raise = !acts.agg.is_empty();
        // One strength-plus-draw score drives raise and fold decisions.
        let score: Vec<f32> = (0..HANDS).map(|h| b.strength_pct[h] + 0.5 * b.draw[h]).collect();
        let mut m1 = vec![0f32; HANDS];
        let mut m2 = vec![0f32; HANDS];

        if v.to_call <= 0.0 {
            share_member(&b.strength_pct, reach, 1.0, f64::from(clamp01(value)) * total, false, &mut m1);
            let rest: Vec<f32> = (0..HANDS).map(|h| reach[h] * (1.0 - m1[h])).collect();
            let bluff_score: Vec<f32> = (0..HANDS).map(|h| 0.6 * b.draw[h] + 0.4 * (1.0 - b.strength_pct[h])).collect();
            share_member(&bluff_score, &rest, 1.0, f64::from(clamp01(bluff)) * total, false, &mut m2);
            for h in 0..HANDS {
                if reach[h] > 0.0 {
                    let pb = m1[h] + (1.0 - m1[h]) * m2[h];
                    acts.emit(out, h, 0.0, 1.0 - pb, pb);
                }
            }
            return;
        }

        let facing_bet = v.raises_this_street <= 1;
        let (raise_share, mut fold_share) = if facing_bet {
            let f = v.to_call / (v.pot - v.to_call).max(1e-9);
            let odds = f / (1.0 + 2.0 * f);
            let rs = if v.actor_checked_this_street { check_raise } else { raise_vs_bet };
            (rs, (f64::from(fold_bet) * (odds * 3.0).powf(f64::from(p[param::SIZE_SENS]))).min(0.98) as f32)
        } else {
            (p[param::RERAISE], fold_raise)
        };
        let spr_after = (v.stack_behind - v.to_call) / (v.pot + v.to_call);
        if spr_after <= f64::from(p[param::COMMIT_SPR]) {
            fold_share *= 0.5;
        }
        if can_raise {
            share_member(&score, reach, 1.5, f64::from(clamp01(raise_share)) * total, false, &mut m1);
        } else {
            m1.fill(0.0);
        }
        share_member(&score, reach, 1.5, f64::from(clamp01(fold_share)) * total, true, &mut m2);
        for h in 0..HANDS {
            if reach[h] > 0.0 {
                let pf = m2[h].min(1.0 - m1[h]);
                acts.emit(out, h, pf, 1.0 - m1[h] - pf, m1[h]);
            }
        }
    }
}

impl OpponentModel for ProfileModel {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        out[..ctx.view.actions.len() * HANDS].fill(0.0);
        match ctx.view.street {
            Street::Preflop => self.preflop(ctx, out),
            _ => self.postflop(ctx, out),
        }
    }
    fn profile_hash(&self) -> u64 {
        self.profile.hash()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::eval::Evaluator;
    use std::sync::OnceLock;

    const ARCHS: [Archetype; 5] = [Archetype::Nit, Archetype::Tag, Archetype::Lag, Archetype::Station, Archetype::Maniac];

    fn ranking() -> &'static PreflopRanking {
        static R: OnceLock<PreflopRanking> = OnceLock::new();
        R.get_or_init(|| {
            let classes = crate::canon::enumerate();
            // Any fixed pseudo-random order works to test the band arithmetic.
            let eq: Vec<f64> = (0..classes.list.len()).map(|i| ((i as u64).wrapping_mul(2654435761) % 1000) as f64).collect();
            preflop_ranking(&eq, &classes)
        })
    }

    fn act(kind: ActionKind, id: &str) -> Action {
        Action { id: id.into(), kind, amount: 0.0, size_frac: None }
    }
    fn acts(passive: ActionKind, fold: bool, aggr: &[ActionKind]) -> Vec<Action> {
        let mut v = Vec::new();
        if fold { v.push(act(ActionKind::Fold, "f")); }
        v.push(act(passive, "p"));
        v.extend(aggr.iter().enumerate().map(|(i, &k)| act(k, &format!("a{i}"))));
        v
    }

    fn view<'a>(street: Street, board: &'a [u8], actor: Seat, actions: &'a [Action]) -> NodeView<'a> {
        NodeView { street, board, actor, pot: 6.0, to_call: 0.0, stack_behind: 94.0, opp_stack_behind: 94.0,
            raises_this_street: 0, limped: false, actor_checked_this_street: false, actions }
    }

    fn live_reach(board: &[u8]) -> Vec<f32> {
        let m = pairtable::card_mask(board);
        bucket::hand_cards().iter().map(|h| if pairtable::card_mask(h) & m == 0 { 1.0 } else { 0.0 }).collect()
    }
    use crate::pairtable;

    struct Setup { reach: Vec<f32>, nb: bucket::NodeBuckets }
    fn setup(board: &[u8]) -> Setup {
        let bb = bucket::BoardBuckets::new(&Evaluator::new(), board);
        let reach = live_reach(board);
        let mut nb = bucket::NodeBuckets::new();
        bb.percentiles(&reach, &mut nb);
        Setup { reach, nb }
    }

    fn run(a: Archetype, s: &Setup, v: NodeView) -> Vec<f32> {
        let n = v.actions.len();
        let ctx = PolicyCtx { view: v, reach: &s.reach, buckets: Some(&s.nb), ranking: ranking() };
        let mut out = vec![0f32; n * HANDS];
        ProfileModel { profile: Profile::preset(a) }.policy(&ctx, &mut out);
        out
    }

    fn check_sums(out: &[f32], reach: &[f32], n: usize) {
        for h in (0..HANDS).filter(|&h| reach[h] > 0.0) {
            let s: f32 = (0..n).map(|a| out[a * HANDS + h]).sum();
            assert!((s - 1.0).abs() < 1e-6, "hand {h} sums to {s}");
            assert!((0..n).all(|a| out[a * HANDS + h] >= -1e-7));
        }
    }

    const FLOP: [u8; 3] = [48, 37, 18];
    const TURN: [u8; 4] = [48, 37, 18, 9];
    const RIVER: [u8; 5] = [48, 37, 18, 9, 4];

    #[test]
    fn presets_load_validate_and_hash() {
        let all = load_presets(PRESETS_JSON).unwrap();
        let hashes: Vec<u64> = all.iter().map(|(_, p)| p.hash()).collect();
        for i in 0..5 { for j in i + 1..5 { assert_ne!(hashes[i], hashes[j]); } }
        let mut p = Profile::preset(Archetype::Tag);
        assert_eq!(Profile::from_slice(&p.params).unwrap(), p);
        assert_eq!(p.hash(), Profile::preset(Archetype::Tag).hash());
        let h = p.hash();
        p.params[param::PRE_LIMP] = -0.0;
        assert_eq!(p.hash(), { p.params[param::PRE_LIMP] = 0.0; p.hash() });
        assert_ne!(h, 0);
        assert!(Profile::from_slice(&[0.5; 31]).is_err());
        let mut bad = p.params;
        bad[param::SIZE_BIAS] = 1.5;
        assert!(Profile::from_slice(&bad).is_err());
        bad[param::SIZE_BIAS] = f32::NAN;
        assert!(Profile::from_slice(&bad).is_err());
    }

    #[test]
    fn preflop_sums_and_fractions() {
        let ones = vec![1f32; HANDS];
        let s = Setup { reach: ones.clone(), nb: bucket::NodeBuckets::new() };
        let mass = |out: &[f32], a: usize| out[a * HANDS..(a + 1) * HANDS].iter().map(|&x| f64::from(x)).sum::<f64>() / HANDS as f64;
        for a in ARCHS {
            let p = Profile::preset(a).params;
            // SB first to act: fold, limp, raise.
            let al = acts(ActionKind::Call, true, &[ActionKind::Raise]);
            let out = run(a, &s, view(Street::Preflop, &[], Seat::Sb, &al));
            check_sums(&out, &ones, 3);
            assert!((mass(&out, 2) - f64::from(p[param::PRE_OPEN])).abs() < 0.005);
            assert!((mass(&out, 1) - f64::from(p[param::PRE_LIMP])).abs() < 0.005);
            // BB facing a limp.
            let al = acts(ActionKind::Check, false, &[ActionKind::Raise]);
            let mut v = view(Street::Preflop, &[], Seat::Bb, &al);
            v.limped = true;
            let out = run(a, &s, v);
            check_sums(&out, &ones, 2);
            assert!((mass(&out, 1) - f64::from(p[param::PRE_VS_LIMP_RAISE])).abs() < 0.005);
            // Facing raises at levels 1..4: continue and re-raise shares.
            let levels = [(1, param::PRE_DEFEND, param::PRE_3BET), (2, param::PRE_CONT_3BET, param::PRE_4BET),
                (3, param::PRE_CONT_4BET, param::PRE_5BET), (4, param::PRE_CONT_5BET, usize::MAX)];
            for (level, cont, rer) in levels {
                let al = acts(ActionKind::Call, true, if rer == usize::MAX { &[] } else { &[ActionKind::Raise] });
                let mut v = view(Street::Preflop, &[], if level % 2 == 1 { Seat::Bb } else { Seat::Sb }, &al);
                v.raises_this_street = level;
                v.to_call = 2.0;
                let out = run(a, &s, v);
                check_sums(&out, &ones, al.len());
                let cont_mass = 1.0 - mass(&out, 0);
                assert!((cont_mass - f64::from(p[cont])).abs() < 0.005, "{a:?} level {level}");
                if rer != usize::MAX {
                    assert!((mass(&out, 2) - f64::from(p[rer].min(p[cont]))).abs() < 0.005);
                }
            }
        }
    }

    fn postflop_nodes() -> Vec<(Street, Vec<u8>, f64, u32, bool, Vec<Action>)> {
        use ActionKind::*;
        let mut v = Vec::new();
        for (st, b) in [(Street::Flop, FLOP.to_vec()), (Street::Turn, TURN.to_vec()), (Street::River, RIVER.to_vec())] {
            v.push((st, b.clone(), 0.0, 0, false, acts(Check, false, &[Bet, Bet, Bet])));
            v.push((st, b.clone(), 0.0, 0, false, acts(Check, false, &[Allin])));
            v.push((st, b.clone(), 6.0, 1, false, acts(Call, true, &[Raise, Allin])));
            v.push((st, b.clone(), 6.0, 1, true, acts(Call, true, &[Raise])));
            v.push((st, b.clone(), 6.0, 2, false, acts(Call, true, &[Allin])));
            v.push((st, b.clone(), 6.0, 3, false, acts(Call, true, &[])));
        }
        v
    }

    #[test]
    fn postflop_probabilities_sum_to_one() {
        for a in ARCHS {
            for (st, board, to_call, raises, checked, al) in postflop_nodes() {
                let s = setup(&board);
                let mut v = view(st, &board, Seat::Bb, &al);
                v.to_call = to_call;
                v.raises_this_street = raises;
                v.actor_checked_this_street = checked;
                let out = run(a, &s, v);
                check_sums(&out, &s.reach, al.len());
            }
        }
    }

    #[test]
    fn stronger_never_folds_more_on_the_river() {
        let s = setup(&RIVER);
        for a in ARCHS {
            let al = acts(ActionKind::Call, true, &[ActionKind::Raise]);
            let mut v = view(Street::River, &RIVER, Seat::Bb, &al);
            v.to_call = 6.0;
            v.pot = 18.0;
            v.raises_this_street = 1;
            let out = run(a, &s, v);
            // No draws on the river, so strength alone orders the hands.
            let mut live: Vec<usize> = (0..HANDS).filter(|&h| s.reach[h] > 0.0).collect();
            live.sort_by(|&x, &y| s.nb.strength_pct[x].total_cmp(&s.nb.strength_pct[y]));
            let mut prev = f32::MAX;
            for h in live {
                let f = out[h];
                assert!(f <= prev + 1e-6, "{a:?}: fold rose with strength");
                prev = f;
            }
        }
    }

    #[test]
    fn bluff_band_when_checked_to() {
        // On the river the weakest hands bluff, the strongest value bet, the middle checks.
        let s = setup(&RIVER);
        let al = acts(ActionKind::Check, false, &[ActionKind::Bet]);
        let out = run(Archetype::Lag, &s, view(Street::River, &RIVER, Seat::Bb, &al));
        let bet_at = |lo: f32, hi: f32| {
            let hs: Vec<usize> = (0..HANDS).filter(|&h| s.reach[h] > 0.0 && (lo..hi).contains(&s.nb.strength_pct[h])).collect();
            hs.iter().map(|&h| f64::from(out[HANDS + h])).sum::<f64>() / hs.len() as f64
        };
        let (weak, mid, top) = (bet_at(0.0, 0.1), bet_at(0.4, 0.6), bet_at(0.9, 1.0));
        assert!(weak > mid && top > mid, "weak {weak} mid {mid} top {top}");
        assert!(weak > 0.5 && top > 0.9);
    }

    #[test]
    fn station_folds_less_than_nit_to_a_pot_bet() {
        let fold_mass = |a: Archetype, board: &[u8], st: Street| {
            let s = setup(board);
            let al = acts(ActionKind::Call, true, &[ActionKind::Raise]);
            let mut v = view(st, board, Seat::Bb, &al);
            v.to_call = 6.0;
            v.pot = 18.0;
            v.raises_this_street = 1;
            let out = run(a, &s, v);
            out[..HANDS].iter().map(|&x| f64::from(x)).sum::<f64>() / s.reach.iter().map(|&x| f64::from(x)).sum::<f64>()
        };
        for (st, b) in [(Street::Flop, &FLOP[..]), (Street::Turn, &TURN[..]), (Street::River, &RIVER[..])] {
            let (n, c) = (fold_mass(Archetype::Nit, b, st), fold_mass(Archetype::Station, b, st));
            assert!(c < n, "{st:?}: station {c} nit {n}");
        }
    }

    #[test]
    fn range_update_multiplies_by_action_probability() {
        let mut reach = vec![1f32; HANDS];
        let mut pol = vec![0f32; 2 * HANDS];
        pol[HANDS..].fill(0.25);
        update_range(&mut reach, &pol, 1);
        assert!(reach.iter().all(|&r| r == 0.25));
    }
}
