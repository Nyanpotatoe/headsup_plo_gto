//! Timings for the whole-range sweep (SPEC 4.3): `cargo run --release --bin bench_sweep`.

use plo4_engine::{canon::HANDS, eval::Evaluator, rng::Rng, sweep, Tally};
use std::{hint::black_box, time::Instant};

fn main() {
    let eval = Evaluator::new();
    let mut rng = Rng(3);
    let all = vec![1.0f32; HANDS];
    let report = |label: &str, secs: f64, hands: usize| {
        println!("{label}: {:.2} s total, {:.3} ms per hero hand ({hands} hero hands; single-hand query is 17 ms)", secs, secs * 1e3 / hands as f64)
    };

    let c: [u8; 7] = rng.cards();
    let river = [c[0], c[1], c[2], c[3], c[4]];
    let mut out = vec![Tally::default(); HANDS];
    let start = Instant::now();
    sweep::sweep_river(&eval, river, &all, &all, &mut out);
    let live = out.iter().filter(|t| t.total > 0.0).count();
    black_box(&out);
    report("river, 1 board, 1 thread", start.elapsed().as_secs_f64(), live);

    let flop = [c[0], c[1], c[2]];
    let turn = [c[0], c[1], c[2], c[3]];
    let rivers: Vec<[u8; 2]> = (0..52u8).filter(|x| !turn.contains(x)).map(|r| [r, 0]).collect();
    let all_runs: Vec<[u8; 2]> = {
        let deck: Vec<u8> = (0..52).filter(|x| !flop.contains(x)).collect();
        deck.iter().enumerate().flat_map(|(i, &t)| deck[i + 1..].iter().map(move |&r| [t, r])).collect()
    };
    // Systematic sample: evenly spaced runouts.
    let sampled: Vec<[u8; 2]> = (0..256).map(|i| all_runs[i * all_runs.len() / 256]).collect();
    println!("flop runouts available: {}", all_runs.len());

    for threads in [1, 8] {
        let hands = HANDS;
        let start = Instant::now();
        black_box(sweep::sweep_runouts(&eval, &turn, &rivers, &all, &all, threads));
        report(&format!("turn, {} runouts, {threads} thread(s)", rivers.len()), start.elapsed().as_secs_f64(), hands);
        let start = Instant::now();
        black_box(sweep::sweep_runouts(&eval, &flop, &sampled, &all, &all, threads));
        report(&format!("flop sampled, 256 runouts, {threads} thread(s)"), start.elapsed().as_secs_f64(), hands);
        let start = Instant::now();
        black_box(sweep::sweep_runouts(&eval, &flop, &all_runs, &all, &all, threads));
        report(&format!("flop exact, {} runouts, {threads} thread(s)", all_runs.len()), start.elapsed().as_secs_f64(), hands);
    }
}
