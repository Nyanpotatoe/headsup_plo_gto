//! Times the per-board and per-node parts of the hand bucketing (SPEC_D 2.3) and a policy fill.
use plo4_engine::canon::HANDS;
use plo4_engine::decide::bucket::{BoardBuckets, NodeBuckets};
use plo4_engine::eval::Evaluator;
use std::hint::black_box;
use std::time::Instant;

fn main() {
    let eval = Evaluator::new();
    let boards: [&[u8]; 3] = [&[48, 37, 18], &[48, 37, 18, 9], &[48, 37, 18, 9, 4]];
    let mut nb = NodeBuckets::new();
    let reach = vec![1.0f32; HANDS];
    for (name, b) in ["flop", "turn", "river"].iter().zip(boards) {
        black_box(BoardBuckets::new(&eval, b)); // warm the hand table
        let t = Instant::now();
        let bb = BoardBuckets::new(&eval, b);
        let per_board = t.elapsed().as_secs_f64() * 1e3;
        let t = Instant::now();
        for _ in 0..20 {
            bb.percentiles(&reach, &mut nb);
        }
        println!("{name}: per board {per_board:.1} ms, per node percentiles {:.2} ms", t.elapsed().as_secs_f64() * 1e3 / 20.0);
    }
}
