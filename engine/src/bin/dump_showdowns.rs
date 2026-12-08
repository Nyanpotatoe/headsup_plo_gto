//! Prints random showdowns for verify/check_phevaluator.py: 4+4 hole cards, 5 board cards, sign.

use plo4_engine::{eval::Evaluator, pairtable, rng::Rng};
use std::io::Write;

fn main() -> std::io::Result<()> {
    let count: usize = std::env::args().nth(1).map_or(1_000_000, |a| a.parse().expect("count"));
    let eval = Evaluator::new();
    let mut rng = Rng(2);
    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    for _ in 0..count {
        let c: [u8; 13] = rng.cards();
        let table = pairtable::build(&eval, &c[8..]);
        let strength = |h: &[u8]| pairtable::omaha_strength(&table, &pairtable::hand_pairs([h[0], h[1], h[2], h[3]]));
        let sign = strength(&c[..4]).cmp(&strength(&c[4..8])) as i8;
        for card in c {
            write!(out, "{card} ")?;
        }
        writeln!(out, "{sign}")?;
    }
    out.flush()
}
