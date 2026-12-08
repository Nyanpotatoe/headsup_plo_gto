//! Pilot for the nuts columns: `cargo run --release --bin pilot_nuts -- [boards] [threads] [seed]`.

use plo4_engine::{canon, eval::Evaluator, nuts_stats};
use std::time::Instant;

fn main() {
    let arg = |i: usize, default: u64| std::env::args().nth(i).map_or(default, |s| s.parse().expect("number"));
    let (boards, threads, seed) = (arg(1, 200), arg(2, 8) as usize, arg(3, 1));
    let eval = Evaluator::new();
    let classes = canon::enumerate();
    let start = Instant::now();
    let s = nuts_stats::compute(&eval, &classes, boards, seed, threads);
    let secs = start.elapsed().as_secs_f64();
    let bps = boards as f64 / secs;
    println!("{boards} boards, {threads} thread(s): {secs:.2} s, {bps:.2} boards/s");

    let mut se = s.se.clone();
    se.sort_by(|a, b| a.partial_cmp(b).expect("finite"));
    let max = se[se.len() - 1];
    let p99 = se[(se.len() as f64 * 0.99) as usize];
    println!("SE: max {max:.5}, p99 {p99:.5}, mean {:.5}", se.iter().sum::<f64>() / se.len() as f64);

    let total: f64 = classes.list.iter().map(|c| c.multiplicity as f64).sum();
    let mean = |f: &dyn Fn(usize) -> f64| classes.list.iter().enumerate().map(|(i, c)| f(i) * c.multiplicity as f64).sum::<f64>() / total;
    println!("weighted mean p_nuts: {:.5}", mean(&|i| s.p_nuts[i]));
    for (k, name) in ["straight", "flush", "full house or better", "trips or lower"].iter().enumerate() {
        println!("  by_cat {name}: {:.5}", mean(&|i| s.by_cat[i][k]));
    }

    let need = (boards as f64 * (max / 0.0035).powi(2)).ceil();
    println!("max SE <= 0.0035 needs about {need:.0} boards (SE scales as 1/sqrt(boards)); at {bps:.2} boards/s that is {:.1} min", need / bps / 60.0);
}
