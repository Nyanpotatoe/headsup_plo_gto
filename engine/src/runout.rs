//! Runout features for one hero hand (SPEC 5.1).

use crate::canon::HANDS;
use crate::eval::{category, Evaluator};
use crate::nuts::Nuts;
use crate::pairtable::{build, card_mask, hand_pairs, omaha_strength};
use crate::range::{board_table, LiveRange};
use std::collections::HashMap;

pub struct RunoutOptions {
    /// None = all runouts; Some(n) = n systematic runouts (every k-th, offset from `seed`).
    pub flop_runouts: Option<usize>,
    pub seed: u64,
    /// `n_outs_strong`: rivers where hero's win >= this.
    pub strong_threshold: f64,
    pub threads: usize,
}

impl Default for RunoutOptions {
    fn default() -> Self {
        RunoutOptions {
            flop_runouts: Some(256),
            seed: 1,
            strong_threshold: 0.9,
            threads: std::thread::available_parallelism().map_or(1, |n| n.get()),
        }
    }
}

/// Category arrays use `eval::category` order: 0 high card .. 8 straight flush.
#[derive(Clone, Debug, PartialEq)]
pub struct RunoutFeatures {
    pub runouts: usize,
    pub eq_now: f64,
    /// p10..p90 of win(rho), weighted by W(rho).
    pub eq_deciles: [f64; 9],
    pub eq_variance: f64,
    pub p_nuts: f64,
    pub p_cat: [f64; 9],
    pub eq_given_cat: [Option<f64>; 9],
    pub p_nuts_by_cat: [f64; 9],
    /// Flop and turn only.
    pub cur_strength_pct: Option<f64>,
    /// Turn only.
    pub n_outs_nut: Option<u8>,
    /// Turn only.
    pub n_outs_strong: Option<u8>,
    pub blocker_delta_eq: f64,
}

/// One evaluated runout.
struct Rec {
    /// Opponent weight W(rho) with hero removal, and the weight-times-win numerator.
    w: f64,
    num: f64,
    /// The same without hero removal (SPEC 5.1 blocker_delta_eq).
    nr_w: f64,
    nr_num: f64,
    cat: usize,
    nuts: bool,
}

/// The runouts to evaluate, each a slice of 0..2 cards completing `board`.
fn pick_runouts(hero: [u8; 4], board: &[u8], opts: &RunoutOptions) -> Vec<Vec<u8>> {
    let deck: Vec<u8> = (0..52).filter(|c| !hero.contains(c) && !board.contains(c)).collect();
    match board.len() {
        5 => vec![vec![]],
        4 => deck.iter().map(|&r| vec![r]).collect(),
        3 => {
            let mut all = Vec::with_capacity(990);
            for (i, &t) in deck.iter().enumerate() {
                all.extend(deck[i + 1..].iter().map(|&r| vec![t, r]));
            }
            match opts.flop_runouts {
                Some(n) if n < all.len() => {
                    // n evenly spaced indices (every total/n-th), rotated by the seed.
                    let (total, n) = (all.len(), n.max(1));
                    let offset = opts.seed as usize % total;
                    (0..n).map(|j| all[(offset + j * total / n) % total].clone()).collect()
                }
                _ => all,
            }
        }
        _ => panic!("board needs 3 to 5 cards"),
    }
}

/// Weighted quantile: the smallest value whose cumulative weight reaches `q` of the total.
fn quantile(sorted: &[(f64, f64)], total: f64, q: f64) -> f64 {
    let target = q * total;
    let mut acc = 0.0;
    for &(v, w) in sorted {
        acc += w;
        if acc >= target {
            return v;
        }
    }
    sorted.last().map_or(0.0, |x| x.0)
}

/// `board` has 3, 4 or 5 cards; `opp_weights` has `canon::HANDS` entries indexed by `canon::hand_index`.
pub fn features(eval: &Evaluator, hero: [u8; 4], board: &[u8], opp_weights: &[f32], opts: &RunoutOptions) -> RunoutFeatures {
    assert_eq!(opp_weights.len(), HANDS, "weights must have one entry per hand");
    let hero_mask = card_mask(&hero);
    let hero_pairs = hand_pairs(hero);
    // Dead = board only: hands that overlap hero stay in for the no-removal tally.
    let range = LiveRange::new(opp_weights, board);
    let runouts = pick_runouts(hero, board, opts);

    let work = |chunk: &[Vec<u8>]| -> Vec<Rec> {
        let mut cache = HashMap::new();
        chunk
            .iter()
            .map(|r| {
                let table = board_table(eval, board, r, &mut cache);
                let own = omaha_strength(&table, &hero_pairs);
                let runout_mask = card_mask(r);
                let mut rec = Rec { w: 0.0, num: 0.0, nr_w: 0.0, nr_num: 0.0, cat: category(own) as usize, nuts: Nuts::new(&table).is_nuts(own, hero) };
                for o in &range.hands {
                    if o.mask & runout_mask != 0 {
                        continue;
                    }
                    let theirs = omaha_strength(&table, &o.pairs);
                    let w = f64::from(o.weight);
                    let score = if theirs < own { w } else if theirs == own { 0.5 * w } else { 0.0 };
                    rec.nr_w += w;
                    rec.nr_num += score;
                    if o.mask & hero_mask == 0 {
                        rec.w += w;
                        rec.num += score;
                    }
                }
                rec
            })
            .collect()
    };
    let recs: Vec<Rec> = std::thread::scope(|scope| {
        let size = runouts.len().div_ceil(opts.threads.max(1)).max(1);
        let workers: Vec<_> = runouts.chunks(size).map(|c| scope.spawn(|| work(c))).collect();
        workers.into_iter().flat_map(|w| w.join().expect("worker panicked")).collect()
    });

    // Aggregates, in runout order so the result does not depend on the thread count.
    let (mut w_sum, mut num_sum, mut nr_w, mut nr_num, mut nuts_w) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut cat_w, mut cat_num, mut cat_nuts) = ([0.0; 9], [0.0; 9], [0.0; 9]);
    for r in &recs {
        w_sum += r.w;
        num_sum += r.num;
        nr_w += r.nr_w;
        nr_num += r.nr_num;
        cat_w[r.cat] += r.w;
        cat_num[r.cat] += r.num;
        if r.nuts {
            nuts_w += r.w;
            cat_nuts[r.cat] += r.w;
        }
    }
    let div = |a: f64, b: f64| if b > 0.0 { a / b } else { 0.0 };
    let eq_now = div(num_sum, w_sum);

    let mut wins: Vec<(f64, f64)> = recs.iter().filter(|r| r.w > 0.0).map(|r| (r.num / r.w, r.w)).collect();
    wins.sort_by(|a, b| a.0.total_cmp(&b.0));
    let eq_deciles = std::array::from_fn(|i| quantile(&wins, w_sum, (i + 1) as f64 / 10.0));
    let eq_variance = div(wins.iter().map(|&(v, w)| w * (v - eq_now) * (v - eq_now)).sum::<f64>(), w_sum);

    let cur_strength_pct = (board.len() < 5).then(|| {
        let table = build(eval, board);
        let own = omaha_strength(&table, &hero_pairs);
        let (mut below, mut total) = (0.0, 0.0);
        for o in range.hands.iter().filter(|o| o.mask & hero_mask == 0) {
            let theirs = omaha_strength(&table, &o.pairs);
            let w = f64::from(o.weight);
            total += w;
            below += if theirs < own { w } else if theirs == own { 0.5 * w } else { 0.0 };
        }
        div(below, total)
    });
    let outs = |keep: &dyn Fn(&Rec) -> bool| recs.iter().filter(|r| keep(r)).count() as u8;
    let turn = board.len() == 4;

    RunoutFeatures {
        runouts: recs.len(),
        eq_now,
        eq_deciles,
        eq_variance,
        p_nuts: div(nuts_w, w_sum),
        p_cat: cat_w.map(|w| div(w, w_sum)),
        eq_given_cat: std::array::from_fn(|c| (cat_w[c] > 0.0).then(|| cat_num[c] / cat_w[c])),
        p_nuts_by_cat: cat_nuts.map(|w| div(w, w_sum)),
        cur_strength_pct,
        n_outs_nut: turn.then(|| outs(&|r| r.nuts)),
        n_outs_strong: turn.then(|| outs(&|r| r.w > 0.0 && r.num / r.w >= opts.strong_threshold)),
        blocker_delta_eq: eq_now - div(nr_num, nr_w),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::canon::hand_index;
    use crate::nuts_stats::category_of;
    use crate::range::{equity, runouts};
    use crate::rng::Rng;

    /// Random range: `keep` hands (sorted ascending cards) with weights 1..=4.
    fn range_of(rng: &mut Rng, keep: usize, avoid: u64) -> (Vec<f32>, Vec<([u8; 4], f64)>) {
        let mut w = vec![0.0; HANDS];
        let mut list = Vec::new();
        while list.len() < keep {
            let mut h: [u8; 4] = rng.cards();
            h.sort();
            let i = hand_index(h);
            if w[i] == 0.0 && card_mask(&h) & avoid == 0 {
                w[i] = 1.0 + rng.below(4) as f32;
                list.push((h, f64::from(w[i])));
            }
        }
        (w, list)
    }

    fn opts(threads: usize) -> RunoutOptions {
        RunoutOptions { flop_runouts: None, threads, ..RunoutOptions::default() }
    }

    fn check_invariants(f: &RunoutFeatures) {
        assert!((f.p_cat.iter().sum::<f64>() - 1.0).abs() < 1e-9);
        assert!((f.p_nuts_by_cat.iter().sum::<f64>() - f.p_nuts).abs() < 1e-9);
        let all = f.p_cat.iter().chain(&f.p_nuts_by_cat).chain(&f.eq_deciles).chain([&f.eq_now, &f.p_nuts]);
        assert!(all.chain(f.eq_given_cat.iter().flatten()).all(|&x| (0.0..=1.0).contains(&x)));
        assert!(f.eq_deciles.windows(2).all(|w| w[0] <= w[1]));
        for c in 0..9 {
            assert_eq!(f.eq_given_cat[c].is_none(), f.p_cat[c] == 0.0);
        }
    }

    #[test]
    fn category_of_matches_eval_category() {
        for s in 1..=7462u16 {
            let bucket = match crate::eval::category(s) {
                4 => 0,
                5 => 1,
                6..=8 => 2,
                _ => 3,
            };
            assert_eq!(category_of(s), bucket, "{s}");
        }
    }

    #[test]
    fn eq_now_equals_pooled_equity_and_is_thread_independent() {
        let eval = Evaluator::new();
        let mut rng = Rng(11);
        for k in 0..10 {
            let n = [3, 4, 5][k % 3];
            let c: [u8; 9] = rng.cards();
            let hero = [c[0], c[1], c[2], c[3]];
            let board = &c[4..4 + n];
            let (w, _) = range_of(&mut rng, if n == 3 { 4000 } else { 20000 }, 0);
            let f = features(&eval, hero, board, &w, &opts(3));
            let dead: Vec<u8> = c[..4 + n].to_vec();
            let live = LiveRange::new(&w, &dead);
            let rs: Vec<Vec<u8>> = match n {
                3 => runouts(hero, [board[0], board[1], board[2]]).iter().map(|r| r.to_vec()).collect(),
                4 => (0..52).filter(|x| !dead.contains(x)).map(|x| vec![x]).collect(),
                _ => vec![vec![]],
            };
            let eq = equity(&eval, hero, board, &rs, &live, 2).pooled;
            assert!((f.eq_now - eq).abs() < 1e-9, "{} vs {eq}", f.eq_now);
            assert_eq!(f.runouts, rs.len());
            check_invariants(&f);
            assert_eq!(f, features(&eval, hero, board, &w, &opts(1)));
        }
    }

    #[test]
    fn sampled_flop_is_thread_independent_and_evenly_spread() {
        let eval = Evaluator::new();
        let mut rng = Rng(12);
        let (w, _) = range_of(&mut rng, 3000, 0);
        let (hero, flop) = ([0, 5, 10, 15], [20, 25, 30]);
        let o = |t| RunoutOptions { flop_runouts: Some(100), seed: 7, threads: t, ..RunoutOptions::default() };
        let (a, b) = (features(&eval, hero, &flop, &w, &o(1)), features(&eval, hero, &flop, &w, &o(3)));
        assert_eq!(a, b);
        assert_eq!(a.runouts, 100);
        assert_eq!(features(&eval, hero, &flop, &w, &o(2)).runouts, 100);
        check_invariants(&a);
    }

    /// Best 2+3 strength using only the board cards given (flop or turn).
    fn current(eval: &Evaluator, hand: [u8; 4], board: &[u8]) -> u16 {
        let mut best = 0;
        for i in 0..4 {
            for j in i + 1..4 {
                for a in 0..board.len() {
                    for b in a + 1..board.len() {
                        for c in b + 1..board.len() {
                            best = best.max(eval.eval5([hand[i], hand[j], board[a], board[b], board[c]]));
                        }
                    }
                }
            }
        }
        best
    }

    fn weighted_quantile(mut v: Vec<(f64, f64)>, q: f64) -> f64 {
        v.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        let total: f64 = v.iter().map(|x| x.1).sum();
        let below = |x: f64| v.iter().filter(|e| e.0 < x).map(|e| e.1).sum::<f64>();
        // Smallest value x with weight(<= x) >= q * total.
        v.iter().map(|e| e.0).find(|&x| below(x) + v.iter().filter(|e| e.0 == x).map(|e| e.1).sum::<f64>() >= q * total - 1e-12).unwrap()
    }

    #[test]
    fn turn_features_match_brute_force() {
        let eval = Evaluator::new();
        let mut rng = Rng(13);
        for _ in 0..5 {
            let c: [u8; 8] = rng.cards();
            let (hero, board) = ([c[0], c[1], c[2], c[3]], &c[4..8]);
            let (w, list) = range_of(&mut rng, 300, 0);
            let thr = 0.6;
            let f = features(&eval, hero, board, &w, &RunoutOptions { strong_threshold: thr, ..opts(2) });

            let (mut wsum, mut nr_num, mut nr_w) = (0.0, 0.0, 0.0);
            let (mut cat_w, mut cat_win, mut cat_nuts) = ([0.0; 9], [0.0; 9], [0.0; 9]);
            let (mut nuts_w, mut wins, mut outs_nut, mut outs_strong) = (0.0, vec![], 0, 0);
            for r in (0..52u8).filter(|x| !c.contains(x)) {
                let b5 = [board[0], board[1], board[2], board[3], r];
                let own = eval.omaha_brute(hero, b5);
                let (mut num, mut wt) = (0.0, 0.0);
                for (h, hw) in &list {
                    if h.contains(&r) || h.iter().any(|x| board.contains(x)) {
                        continue;
                    }
                    let theirs = eval.omaha_brute(*h, b5);
                    let s = if theirs < own { *hw } else if theirs == own { 0.5 * hw } else { 0.0 };
                    nr_num += s;
                    nr_w += hw;
                    if !h.iter().any(|x| hero.contains(x)) {
                        num += s;
                        wt += hw;
                    }
                }
                // Explicit nuts search: best 2+3 over every pair of the other 43 cards.
                let free: Vec<u8> = (0..52).filter(|x| !hero.contains(x) && !b5.contains(x)).collect();
                let mut nut = 0;
                for i in 0..free.len() {
                    for j in i + 1..free.len() {
                        nut = nut.max(current5(&eval, [free[i], free[j]], b5));
                    }
                }
                let is_nuts = own >= nut;
                let cat = crate::eval::category(own) as usize;
                wsum += wt;
                cat_w[cat] += wt;
                cat_win[cat] += num;
                if is_nuts {
                    nuts_w += wt;
                    cat_nuts[cat] += wt;
                    outs_nut += 1;
                }
                if wt > 0.0 {
                    wins.push((num / wt, wt));
                    if num / wt >= thr {
                        outs_strong += 1;
                    }
                }
            }
            let tot_num: f64 = wins.iter().map(|x| x.0 * x.1).sum();
            let eq = tot_num / wsum;
            let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-9, "{a} vs {b}");
            near(f.eq_now, eq);
            for i in 0..9 {
                near(f.eq_deciles[i], weighted_quantile(wins.clone(), (i + 1) as f64 / 10.0));
                near(f.p_cat[i], cat_w[i] / wsum);
                near(f.p_nuts_by_cat[i], cat_nuts[i] / wsum);
                match f.eq_given_cat[i] {
                    Some(x) => near(x, cat_win[i] / cat_w[i]),
                    None => assert_eq!(cat_w[i], 0.0),
                }
            }
            near(f.eq_variance, wins.iter().map(|&(v, wt)| wt * (v - eq) * (v - eq)).sum::<f64>() / wsum);
            near(f.p_nuts, nuts_w / wsum);
            near(f.blocker_delta_eq, eq - nr_num / nr_w);
            assert_eq!((f.n_outs_nut, f.n_outs_strong), (Some(outs_nut), Some(outs_strong)));

            let own = current(&eval, hero, board);
            let (mut below, mut total) = (0.0, 0.0);
            for (h, hw) in list.iter().filter(|(h, _)| !h.iter().any(|x| board.contains(x) || hero.contains(x))) {
                let t = current(&eval, *h, board);
                total += hw;
                below += if t < own { *hw } else if t == own { 0.5 * hw } else { 0.0 };
            }
            near(f.cur_strength_pct.unwrap(), below / total);
            check_invariants(&f);
        }
    }

    /// Best 2+3 of a pair on a 5-card board.
    fn current5(eval: &Evaluator, pair: [u8; 2], b: [u8; 5]) -> u16 {
        let mut best = 0;
        for x in 0..5 {
            for y in x + 1..5 {
                for z in y + 1..5 {
                    best = best.max(eval.eval5([pair[0], pair[1], b[x], b[y], b[z]]));
                }
            }
        }
        best
    }

    #[test]
    fn hero_sharing_no_card_with_the_range_has_zero_blocker_effect() {
        let eval = Evaluator::new();
        let mut rng = Rng(14);
        let c: [u8; 7] = rng.cards();
        let (hero, flop) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6]]);
        let (w, _) = range_of(&mut rng, 500, card_mask(&hero));
        let f = features(&eval, hero, &flop, &w, &RunoutOptions { flop_runouts: Some(64), ..RunoutOptions::default() });
        assert_eq!(f.blocker_delta_eq, 0.0);
        // And a range made of hero-overlapping hands has a nonzero effect.
        let (w2, _) = range_of(&mut rng, 3000, 0);
        let g = features(&eval, hero, &flop, &w2, &RunoutOptions { flop_runouts: Some(64), ..RunoutOptions::default() });
        assert!(g.blocker_delta_eq != 0.0);
    }

    #[test]
    fn river_collapses_to_one_runout() {
        let eval = Evaluator::new();
        let mut rng = Rng(15);
        let c: [u8; 9] = rng.cards();
        let (w, _) = range_of(&mut rng, 2000, 0);
        let f = features(&eval, [c[0], c[1], c[2], c[3]], &c[4..], &w, &RunoutOptions::default());
        assert_eq!((f.runouts, f.eq_variance, f.cur_strength_pct, f.n_outs_nut), (1, 0.0, None, None));
        assert!(f.eq_deciles.iter().all(|&d| d == f.eq_now));
    }
}
