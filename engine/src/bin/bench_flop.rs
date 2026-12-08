//! Timings for the flop calculation (SPEC 5): `cargo run --release --bin bench_flop`.

use plo4_engine::{canon::{hand_index, HANDS}, eval::Evaluator, pairtable, range::{self, LiveRange}, rng::Rng};
use std::{collections::HashMap, hint::black_box, time::Instant};

fn ms(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1e3
}

fn weights(f: impl Fn([u8; 4]) -> f32) -> Vec<f32> {
    let mut w = vec![0.0; HANDS];
    for d in 3..52u8 {
        for c in 2..d {
            for b in 1..c {
                for a in 0..b {
                    w[hand_index([a, b, c, d])] = f([a, b, c, d]);
                }
            }
        }
    }
    w
}

fn main() {
    let eval = Evaluator::new();
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get());
    let mut rng = Rng(3);

    let hands: Vec<[u8; 5]> = (0..1_000_000).map(|_| rng.cards()).collect();
    let start = Instant::now();
    for _ in 0..20 {
        black_box(black_box(&hands).iter().map(|&h| u64::from(eval.eval5(h))).sum::<u64>());
    }
    println!("eval5, random hands, 1 thread: {:.0} M/s", 20.0 / ms(start) * 1e3);

    let (hero, flop) = ([51, 50, 45, 41], [38, 22, 9]); // As Ah Kd Qd on Jh 7h 4d
    let all = range::runouts(hero, flop);
    let start = Instant::now();
    for r in &all {
        black_box(pairtable::build(&eval, &[flop[0], flop[1], flop[2], r[0], r[1]]));
    }
    println!("990 pair tables, full, 1 thread: {:.1} ms", ms(start));
    let start = Instant::now();
    let mut turn_tables = HashMap::new();
    for r in &all {
        let turn = [flop[0], flop[1], flop[2], r[0]];
        let base = turn_tables.entry(r[0]).or_insert_with(|| pairtable::build(&eval, &turn));
        black_box(pairtable::add_river(&eval, base, turn, r[1]));
    }
    println!("990 pair tables, incremental from cached turn tables, 1 thread: {:.1} ms", ms(start));

    let dead = [hero[0], hero[1], hero[2], hero[3], flop[0], flop[1], flop[2]];
    let uniform_weights = weights(|_| 1.0);
    let uniform = LiveRange::new(&uniform_weights, &dead);
    println!("\nflop equity vs uniform range ({} hands)", uniform.hands.len());
    for n in [1, threads] {
        let start = Instant::now();
        let eq = range::equity(&eval, hero, &flop, &all, &uniform, n);
        println!("exact, 990 runouts, {n} thread(s): {:.0} ms, equity {:.4}", ms(start), eq.pooled);
    }

    // Error is measured by drawing many samples from each spot's exact per-runout results.
    const SPOTS: usize = 20;
    const DRAWS: usize = 500;
    let sizes = [64, 128, 256, 512];
    let mut squares = [[0.0f64; 2]; 4];
    let mut times = [0.0; 4];
    for _ in 0..SPOTS {
        let c: [u8; 7] = rng.cards();
        let (hero, flop) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6]]);
        let opponents = LiveRange::new(&uniform_weights, &c);
        let all = range::runouts(hero, flop);
        let exact = range::equity(&eval, hero, &flop, &all, &opponents, threads);
        for (s, &n) in sizes.iter().enumerate() {
            let step = all.len() as f64 / n as f64;
            let first: Vec<[u8; 2]> = (0..n).map(|i| all[(i as f64 * step) as usize]).collect();
            let start = Instant::now();
            black_box(range::equity(&eval, hero, &flop, &first, &opponents, threads).pooled);
            times[s] += ms(start);
            for _ in 0..DRAWS {
                let mut order: Vec<usize> = (0..all.len()).collect();
                for i in 0..n {
                    order.swap(i, i + rng.below(all.len() - i));
                }
                let offset = rng.below(1000) as f64 / 1000.0;
                let systematic: Vec<usize> = (0..n).map(|i| ((i as f64 + offset) * step) as usize).collect();
                for (m, picks) in [&order[..n], &systematic[..]].into_iter().enumerate() {
                    let sum = picks.iter().fold((0.0, 0.0), |a, &i| { let t = exact.per_runout[i]; (a.0 + t.below + 0.5 * t.tied, a.1 + t.total) });
                    squares[s][m] += (sum.0 / sum.1 - exact.pooled).powi(2);
                }
            }
        }
    }
    println!("\nsampled runouts vs exact, {SPOTS} random spots, {DRAWS} draws each, RMS error in pp");
    for (s, n) in sizes.iter().enumerate() {
        let rms = |m: usize| (squares[s][m] / (SPOTS * DRAWS) as f64).sqrt() * 100.0;
        println!("{n} runouts: {:.0} ms, random {:.2}, systematic {:.2}", times[s] / SPOTS as f64, rms(0), rms(1));
    }

    println!("\nbias of the unweighted runout mean (v0.1) against an AA** range");
    let aces = |h: [u8; 4]| if h.iter().filter(|&&c| c >> 2 == 12).count() >= 2 { 1.0 } else { 0.0 };
    let aces_weights = weights(aces);
    for (name, hero, flop) in [
        ("KsKhQsJh on Ts 9h 2c", [47, 46, 43, 38], [35, 30, 0]),
        ("As7s6h5h on 8s 4h 2c", [51, 23, 18, 14], [27, 10, 0]),
    ] {
        let dead = [hero[0], hero[1], hero[2], hero[3], flop[0], flop[1], flop[2]];
        let live = LiveRange::new(&aces_weights, &dead);
        let eq = range::equity(&eval, hero, &flop, &range::runouts(hero, flop), &live, threads);
        let wins: Vec<f64> = eq.per_runout.iter().filter(|t| t.total > 0.0).map(|t| t.equity()).collect();
        let unweighted = wins.iter().sum::<f64>() / wins.len() as f64;
        println!("{name}: weighted {:.2}%, unweighted {:.2}%", eq.pooled * 100.0, unweighted * 100.0);
    }
}
