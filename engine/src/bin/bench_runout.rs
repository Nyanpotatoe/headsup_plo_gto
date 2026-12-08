//! Timings for `runout::features`: `cargo run --release --bin bench_runout`.

use plo4_engine::{canon::HANDS, eval::Evaluator, rng::Rng, runout::{features, RunoutOptions}};
use std::time::Instant;

fn main() {
    let eval = Evaluator::new();
    let all = std::thread::available_parallelism().map_or(1, |n| n.get());
    let mut rng = Rng(3);
    let uniform = vec![1.0f32; HANDS];
    let mut narrow = vec![0.0f32; HANDS]; // about 5% of hands
    for w in narrow.iter_mut() {
        if rng.below(20) == 0 {
            *w = 1.0 + rng.below(4) as f32;
        }
    }
    let (hero, flop) = ([51, 50, 45, 41], [38, 22, 9]); // As Ah Kd Qd on Jh 7h 4d
    println!("threads available: {all}");
    println!("{:<8} {:<14} {:>8} {:>10} {:>9}", "range", "spot", "threads", "ms", "eq_now");
    for (name, w) in [("uniform", &uniform), ("narrow", &narrow)] {
        let spots: [(&str, &[u8], Option<usize>); 4] = [
            ("flop 256", &flop, Some(256)),
            ("flop exact", &flop, None),
            ("turn", &[38, 22, 9, 17], None),
            ("river", &[38, 22, 9, 17, 2], None),
        ];
        for (spot, board, n) in spots.iter() {
            for threads in [1, all] {
                let o = RunoutOptions { flop_runouts: *n, threads, ..RunoutOptions::default() };
                let start = Instant::now();
                let f = features(&eval, hero, board, w, &o);
                let ms = start.elapsed().as_secs_f64() * 1e3;
                println!("{name:<8} {spot:<14} {threads:>8} {ms:>10.1} {:>9.4}", f.eq_now);
            }
        }
    }
}
