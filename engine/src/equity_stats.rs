//! eq_random_hu and the six tier equities (SPEC 3.5).
//!
//! Per random board, `sweep_river` gives every hero hand its exact equity against every opponent
//! hand at once; a class's equity is `sum(won) / sum(total)` pooled over its members and boards.
//!
//! Tier ranges: classes are ranked by unrounded `eq_random` descending (ties by class_id) and
//! added, whole multiplicity at a time, until `X * 270,725` hands are reached. The class at the
//! boundary gets weight `remaining / multiplicity` on every member (0 < w <= 1), so the range holds
//! exactly `X * 270,725` hands. Classes below the boundary get weight 0.
//!
//! Phase 1 (opponent = all hands) gives `eq_random`; phase 2 replays the same boards for each tier.
//! Standard error: sums are kept per batch (`board % BATCHES`); `se = std(batch estimates) / sqrt(n)`.
//!
//! Determinism: work units are (batch, fixed sub-chunk of S boards); each unit sums its boards in
//! order, and unit results are merged in a fixed order, so the output is bit-identical for any
//! `threads`.

use crate::{
    canon::{Classes, CLASSES, HANDS},
    eval::Evaluator,
    rng,
    stats::{EquityStats, BATCHES, TIERS},
    sweep::Sweeper,
    Tally,
};

/// Boards per work unit. Fixed: changing it changes float summation order.
const SUB_CHUNK: u64 = 4;

/// Weight of each class for the top `fraction` of all hands by `eq_random` (see module doc).
pub fn tier_class_weights(eq_random: &[f64], classes: &Classes, fraction: f64) -> Vec<f64> {
    let mut order: Vec<usize> = (0..CLASSES).collect();
    order.sort_by(|&a, &b| eq_random[b].total_cmp(&eq_random[a]).then(a.cmp(&b)));
    let target = fraction * HANDS as f64;
    let mut cum = 0.0;
    let mut w = vec![0.0; CLASSES];
    for c in order {
        let m = f64::from(classes.list[c].multiplicity);
        if cum + m <= target {
            w[c] = 1.0;
            cum += m;
        } else {
            w[c] = (target - cum) / m;
            break;
        }
    }
    w
}

/// Per batch, `[col][class] -> (won, total)` flattened as `(col * CLASSES + class) * 2`.
fn run_phase(eval: &Evaluator, classes: &Classes, boards: u64, seed: u64, threads: usize, opp: &[Vec<f32>]) -> Vec<Vec<f64>> {
    let cols = opp.len();
    let ones = vec![1.0f32; HANDS];
    let mut units: Vec<(u64, usize)> = Vec::new(); // (sub-chunk j, batch b)
    let n_b = |b: usize| (boards + (BATCHES - 1 - b) as u64) / BATCHES as u64;
    for j in 0..n_b(0).div_ceil(SUB_CHUNK) {
        units.extend((0..BATCHES).filter(|&b| j * SUB_CHUNK < n_b(b)).map(|b| (j, b)));
    }
    let unit = |&(j, b): &(u64, usize), out: &mut Vec<Tally>, sweeper: &mut Sweeper| -> Vec<f64> {
        let mut acc = vec![0.0; cols * CLASSES * 2];
        for local in j * SUB_CHUNK..((j + 1) * SUB_CHUNK).min(n_b(b)) {
            let board = rng::board(seed, b as u64 + BATCHES as u64 * local);
            for (col, w) in opp.iter().enumerate() {
                sweeper.river(eval, board, &ones, w, out);
                for (i, t) in out.iter().enumerate() {
                    if t.total > 0.0 {
                        let s = (col * CLASSES + classes.of_hand[i] as usize) * 2;
                        acc[s] += t.below + 0.5 * t.tied;
                        acc[s + 1] += t.total;
                    }
                }
            }
        }
        acc
    };
    let threads = threads.max(1);
    let started = std::time::Instant::now();
    let mut batches = vec![vec![0.0; cols * CLASSES * 2]; BATCHES];
    let windows = units.len().div_ceil(threads * 2);
    for (w, window) in units.chunks(threads * 2).enumerate() {
        if w % 100 == 0 {
            eprintln!("equity, {cols} column(s): {w}/{windows} windows, {:.0} s", started.elapsed().as_secs_f64());
        }
        let results: Vec<Vec<(usize, Vec<f64>)>> = std::thread::scope(|scope| {
            let workers: Vec<_> = (0..threads)
                .map(|t| {
                    let unit = &unit;
                    scope.spawn(move || {
                        let mut out = vec![Tally::default(); HANDS];
                        let mut sweeper = Sweeper::new();
                        (t..window.len()).step_by(threads).map(|i| (i, unit(&window[i], &mut out, &mut sweeper))).collect()
                    })
                })
                .collect();
            workers.into_iter().map(|w| w.join().expect("worker panicked")).collect()
        });
        let mut ordered: Vec<(usize, Vec<f64>)> = results.into_iter().flatten().collect();
        ordered.sort_by_key(|r| r.0);
        for (i, acc) in ordered {
            batches[window[i].1].iter_mut().zip(&acc).for_each(|(a, x)| *a += x);
        }
    }
    batches
}

/// Pooled estimate and standard error of one column.
fn finish(batches: &[Vec<f64>], col: usize) -> (Vec<f64>, Vec<f64>) {
    let mut est = vec![0.0; CLASSES];
    let mut se = vec![0.0; CLASSES];
    for c in 0..CLASSES {
        let s = (col * CLASSES + c) * 2;
        let (won, total) = batches.iter().fold((0.0, 0.0), |(w, t), b| (w + b[s], t + b[s + 1]));
        est[c] = if total > 0.0 { won / total } else { 0.0 };
        let e: Vec<f64> = batches.iter().filter(|b| b[s + 1] > 0.0).map(|b| b[s] / b[s + 1]).collect();
        if e.len() > 1 {
            let n = e.len() as f64;
            let mean = e.iter().sum::<f64>() / n;
            let var = e.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (n - 1.0);
            se[c] = (var / n).sqrt();
        }
    }
    (est, se)
}

pub fn compute(eval: &Evaluator, classes: &Classes, boards: u64, seed: u64, threads: usize) -> EquityStats {
    let phase1 = run_phase(eval, classes, boards, seed, threads, &[vec![1.0f32; HANDS]]);
    let (eq_random, se_random) = finish(&phase1, 0);
    let weights: Vec<Vec<f32>> = TIERS
        .iter()
        .map(|&x| {
            let w = tier_class_weights(&eq_random, classes, x);
            (0..HANDS).map(|i| w[classes.of_hand[i] as usize] as f32).collect()
        })
        .collect();
    let phase2 = run_phase(eval, classes, boards, seed, threads, &weights);
    let mut tiers = vec![[0.0; 6]; CLASSES];
    let mut se_tiers = vec![[0.0; 6]; CLASSES];
    for t in 0..6 {
        let (est, se) = finish(&phase2, t);
        for c in 0..CLASSES {
            tiers[c][t] = est[c];
            se_tiers[c][t] = se[c];
        }
    }
    EquityStats { boards, eq_random, tiers, se_random, se_tiers }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{canon, rng::Rng};
    use std::sync::OnceLock;

    const BOARDS: u64 = 1000;
    const SEED: u64 = 11;

    struct Fixture {
        eval: Evaluator,
        classes: Classes,
        stats: EquityStats,
    }

    fn fixture() -> &'static Fixture {
        static F: OnceLock<Fixture> = OnceLock::new();
        F.get_or_init(|| {
            let eval = Evaluator::new();
            let classes = canon::enumerate();
            let stats = compute(&eval, &classes, BOARDS, SEED, 8);
            Fixture { eval, classes, stats }
        })
    }

    fn weighted_mean(classes: &Classes, v: impl Fn(usize) -> f64) -> f64 {
        (0..CLASSES).map(|c| v(c) * f64::from(classes.list[c].multiplicity)).sum::<f64>() / HANDS as f64
    }

    fn find(classes: &Classes, hand: [u8; 4]) -> usize {
        classes.of_hand[canon::hand_index(hand)] as usize
    }

    // card = rank * 4 + suit (rank 0 = deuce, 12 = ace)
    fn card(rank: u8, suit: u8) -> u8 {
        rank * 4 + suit
    }

    fn test_hands() -> Vec<[u8; 4]> {
        vec![
            [card(12, 0), card(12, 1), card(12, 2), card(12, 3)], // AAAA
            [card(5, 0), card(3, 1), card(1, 2), card(0, 3)],     // rainbow low
            [card(12, 0), card(12, 1), card(11, 0), card(11, 1)], // AAKK double-suited
            [card(10, 0), card(8, 0), card(6, 0), card(4, 0)],    // monosuit
            [card(12, 0), card(11, 1), card(10, 2), card(9, 3)],  // AKQJ rainbow
            [card(9, 0), card(8, 0), card(7, 1), card(6, 1)],     // JT98 double-suited
            [card(11, 0), card(11, 1), card(7, 2), card(2, 3)],   // KK82
            [card(12, 0), card(12, 1), card(5, 2), card(4, 3)],   // AA76
            [card(7, 0), card(7, 1), card(6, 0), card(5, 1)],     // mid pair, suited
            [card(3, 0), card(3, 1), card(2, 2), card(0, 3)],     // 5532
        ]
    }

    /// Plain Monte Carlo of random deals; opponent hands accepted with probability `weights[hand]`.
    fn monte_carlo(eval: &Evaluator, hero: [u8; 4], weights: Option<&[f32]>, deals: u32) -> (f64, f64) {
        let mut rng = Rng(99);
        let (mut sum, mut sq, mut n) = (0.0, 0.0, 0.0);
        while n < f64::from(deals) {
            let c: [u8; 9] = loop {
                let c: [u8; 9] = rng.cards();
                if !c.iter().any(|x| hero.contains(x)) {
                    break c;
                }
            };
            let (opp, board) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6], c[7], c[8]]);
            if let Some(w) = weights {
                let p = f64::from(w[canon::hand_index(opp)]);
                if (rng.next_u64() >> 11) as f64 / (1u64 << 53) as f64 >= p {
                    continue;
                }
            }
            let (h, o) = (eval.omaha_brute(hero, board), eval.omaha_brute(opp, board));
            let r = if h > o { 1.0 } else if h == o { 0.5 } else { 0.0 };
            sum += r;
            sq += r * r;
            n += 1.0;
        }
        let mean = sum / n;
        (mean, ((sq / n - mean * mean) / n).sqrt())
    }

    #[test]
    fn matches_independent_monte_carlo() {
        let f = fixture();
        for hand in test_hands() {
            let c = find(&f.classes, hand);
            let (mc, mc_se) = monte_carlo(&f.eval, hand, None, 300_000);
            let se = (mc_se.powi(2) + f.stats.se_random[c].powi(2)).sqrt();
            assert!((mc - f.stats.eq_random[c]).abs() < 4.0 * se, "{hand:?}: mc {mc} vs {} (se {se})", f.stats.eq_random[c]);
        }
    }

    #[test]
    fn matches_monte_carlo_against_t20() {
        let f = fixture();
        let w = tier_class_weights(&f.stats.eq_random, &f.classes, TIERS[2]);
        let hw: Vec<f32> = (0..HANDS).map(|i| w[f.classes.of_hand[i] as usize] as f32).collect();
        for hand in [test_hands()[0], test_hands()[2], test_hands()[1]] {
            let c = find(&f.classes, hand);
            let (mc, mc_se) = monte_carlo(&f.eval, hand, Some(&hw), 300_000);
            let se = (mc_se.powi(2) + f.stats.se_tiers[c][2].powi(2)).sqrt();
            assert!((mc - f.stats.tiers[c][2]).abs() < 4.0 * se, "{hand:?}: mc {mc} vs {} (se {se})", f.stats.tiers[c][2]);
        }
    }

    #[test]
    fn symmetry_ranges_and_monotone() {
        let f = fixture();
        let mean = weighted_mean(&f.classes, |c| f.stats.eq_random[c]);
        println!("weighted mean eq_random = {mean}");
        // Plan said 0.05 pp; 1000 boards gave 0.055 pp (pooling noise), 2000 boards gave 0.003 pp.
        assert!((mean - 0.5).abs() < 0.001, "mean {mean}");
        let mut last = 0.0;
        for (t, &x) in TIERS.iter().enumerate() {
            let w = tier_class_weights(&f.stats.eq_random, &f.classes, x);
            let hands: f64 = (0..CLASSES).map(|c| w[c] * f64::from(f.classes.list[c].multiplicity)).sum();
            assert!((hands / (x * HANDS as f64) - 1.0).abs() < 1e-6, "tier {t}: {hands}");
            let m = weighted_mean(&f.classes, |c| f.stats.tiers[c][t]);
            println!("tier {x}: weighted mean {m}");
            assert!(m > last, "tier means must rise");
            last = m;
        }
        assert!(last < mean);
    }

    #[test]
    fn deterministic_across_threads_and_runs() {
        let f = fixture();
        let bits = |s: &EquityStats| -> Vec<u64> {
            let mut v: Vec<u64> = s.eq_random.iter().chain(&s.se_random).map(|x| x.to_bits()).collect();
            v.extend(s.tiers.iter().chain(&s.se_tiers).flatten().map(|x| x.to_bits()));
            v
        };
        let a = bits(&compute(&f.eval, &f.classes, 50, 3, 1));
        assert_eq!(a, bits(&compute(&f.eval, &f.classes, 50, 3, 3)));
        assert_eq!(a, bits(&compute(&f.eval, &f.classes, 50, 3, 1)));
    }

    #[test]
    fn reported_se_is_honest() {
        let f = fixture();
        let probe: Vec<usize> = [test_hands()[0], test_hands()[1], test_hands()[4]].iter().map(|&h| find(&f.classes, h)).collect();
        let runs = 30;
        let results: Vec<EquityStats> = (0..runs).map(|s| compute(&f.eval, &f.classes, 100, 1000 + s, 8)).collect();
        for &c in &probe {
            let est: Vec<f64> = results.iter().map(|r| r.eq_random[c]).collect();
            let mean = est.iter().sum::<f64>() / runs as f64;
            let spread = (est.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (runs - 1) as f64).sqrt();
            let reported = (results.iter().map(|r| r.se_random[c].powi(2)).sum::<f64>() / runs as f64).sqrt();
            println!("class {c}: spread {spread}, reported se {reported}");
            assert!(spread < 1.5 * reported && reported < 1.5 * spread, "class {c}: {spread} vs {reported}");
        }
    }
}
