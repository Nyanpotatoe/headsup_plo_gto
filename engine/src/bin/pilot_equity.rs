//! Pilot for the equity columns: `cargo run --release --bin pilot_equity -- [boards] [threads] [seed]`.

use plo4_engine::{canon, equity_stats, eval::Evaluator};
use std::time::Instant;

fn main() {
    let arg = |i: usize, d: u64| std::env::args().nth(i).map_or(d, |s| s.parse().expect("number"));
    let (boards, threads, seed) = (arg(1, 100), arg(2, 8) as usize, arg(3, 1));
    let eval = Evaluator::new();
    let classes = canon::enumerate();
    let start = Instant::now();
    let s = equity_stats::compute(&eval, &classes, boards, seed, threads);
    let secs = start.elapsed().as_secs_f64();
    println!("{boards} boards, {threads} threads: {secs:.1} s, {:.2} boards/s", boards as f64 / secs);

    let mean = |v: &dyn Fn(usize) -> f64| (0..canon::CLASSES).map(|c| v(c) * f64::from(classes.list[c].multiplicity)).sum::<f64>() / canon::HANDS as f64;
    let report = |name: &str, se: Vec<f64>, eq: &dyn Fn(usize) -> f64| {
        let mut se = se;
        se.sort_by(f64::total_cmp);
        let avg = se.iter().sum::<f64>() / se.len() as f64;
        println!(
            "{name:>10}: SE max {:.5}  p99 {:.5}  mean {:.5}   weighted mean eq {:.5}",
            se[se.len() - 1],
            se[se.len() * 99 / 100],
            avg,
            mean(eq)
        );
    };
    report("eq_random", s.se_random.clone(), &|c| s.eq_random[c]);
    for (t, name) in ["T05", "T10", "T20", "T35", "T50", "T75"].iter().enumerate() {
        report(name, s.se_tiers.iter().map(|x| x[t]).collect(), &|c| s.tiers[c][t]);
    }
}
