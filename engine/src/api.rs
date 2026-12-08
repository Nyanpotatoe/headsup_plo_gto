//! Engine API for the desktop app. The `try_` forms return errors instead of panicking.

use crate::{
    canon::{self, Classes, CLASSES, HANDS},
    equity_stats::tier_class_weights,
    eval::Evaluator,
    pairtable::{build, card_mask},
    range::{tally, LiveRange},
    rng,
    runout::{self, RunoutFeatures, RunoutOptions},
    table::{self, dequantize, Row},
    Tally,
};

/// Complete boards sampled for a preflop analysis.
const PREFLOP_BOARDS: usize = 2000;
const PREFLOP_SEED: u64 = 1;

pub struct Engine {
    eval: Evaluator,
    classes: Classes,
    rows: Vec<Row>,
    /// Dequantized `eq_random` per class, the ranking behind `top_range`.
    eq_random: Vec<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PreflopStats {
    pub class_id: u16,
    pub multiplicity: u16,
    pub eq_random: f64,
    pub tiers: [f64; 6],
    pub p_nuts: f64,
    pub p_nuts_by_cat: [f64; 4],
}

#[derive(Clone, Debug, PartialEq)]
pub enum Analysis {
    Preflop { eq_now: f64, boards: usize },
    Postflop(RunoutFeatures),
}

/// Cards in 0..52, no repeats.
fn check_distinct(cards: &[u8]) -> Result<(), String> {
    let mut seen = 0u64;
    for &c in cards {
        if c >= 52 {
            return Err(format!("card code {c} out of range"));
        }
        if seen >> c & 1 == 1 {
            return Err(format!("card code {c} appears twice"));
        }
        seen |= 1 << c;
    }
    Ok(())
}

fn add(a: Tally, b: Tally) -> Tally {
    Tally { below: a.below + b.below, tied: a.tied + b.tied, total: a.total + b.total }
}

impl Engine {
    pub fn load(table: &[u8], manifest: &str) -> Result<Engine, String> {
        let rows = table::read(table, manifest)?;
        if rows.len() != CLASSES || rows.iter().enumerate().any(|(i, r)| usize::from(r.class_id) != i) {
            return Err(format!("table must hold {CLASSES} rows in class order"));
        }
        let classes = canon::enumerate();
        let eq_random = rows.iter().map(|r| dequantize(r.eq_random_hu)).collect();
        Ok(Engine { eval: Evaluator::new(), classes, rows, eq_random })
    }

    /// Panics on an invalid hand; see `try_preflop`.
    pub fn preflop(&self, hand: [u8; 4]) -> PreflopStats {
        self.try_preflop(hand).expect("invalid hand")
    }

    pub fn try_preflop(&self, hand: [u8; 4]) -> Result<PreflopStats, String> {
        check_distinct(&hand)?;
        let row = &self.rows[self.classes.of_hand[canon::hand_index(hand)] as usize];
        Ok(PreflopStats {
            class_id: row.class_id,
            multiplicity: row.multiplicity,
            eq_random: dequantize(row.eq_random_hu),
            tiers: row.eq_vs_t.map(dequantize),
            p_nuts: dequantize(row.p_nuts_river),
            p_nuts_by_cat: row.p_nuts_by_cat.map(dequantize),
        })
    }

    /// Empty board: sampled preflop equity. 3 to 5 cards: `runout::features`. Panics on invalid
    /// input; see `try_analyze`.
    pub fn analyze(&self, hero: [u8; 4], board: &[u8], opp_weights: &[f32], threads: usize) -> Analysis {
        self.try_analyze(hero, board, opp_weights, threads).expect("invalid analyze input")
    }

    pub fn try_analyze(&self, hero: [u8; 4], board: &[u8], opp_weights: &[f32], threads: usize) -> Result<Analysis, String> {
        if opp_weights.len() != HANDS {
            return Err(format!("expected {HANDS} weights, got {}", opp_weights.len()));
        }
        if opp_weights.iter().any(|w| !w.is_finite() || *w < 0.0) {
            return Err("weights must be finite and not negative".into());
        }
        if matches!(board.len(), 1 | 2) || board.len() > 5 {
            return Err(format!("board must have 0, 3, 4 or 5 cards, got {}", board.len()));
        }
        let all: Vec<u8> = hero.iter().chain(board).copied().collect();
        check_distinct(&all)?;
        let threads = threads.max(1);
        if board.is_empty() {
            return Ok(self.preflop_equity(hero, opp_weights, threads));
        }
        let opts = RunoutOptions { threads, ..RunoutOptions::default() };
        Ok(Analysis::Postflop(runout::features(&self.eval, hero, board, opp_weights, &opts)))
    }

    /// Weight per hand index; the boundary class gets a fractional weight, as in the tiers.
    pub fn top_range(&self, fraction: f64) -> Vec<f32> {
        let w = tier_class_weights(&self.eq_random, &self.classes, fraction.clamp(0.0, 1.0));
        self.classes.of_hand.iter().map(|&c| w[c as usize] as f32).collect()
    }

    /// Equity against the range over `PREFLOP_BOARDS` fixed-seed boards that miss the hero hand.
    fn preflop_equity(&self, hero: [u8; 4], weights: &[f32], threads: usize) -> Analysis {
        let hero_mask = card_mask(&hero);
        let boards: Vec<[u8; 5]> = (0u64..)
            .map(|i| rng::board(PREFLOP_SEED, i))
            .filter(|b| card_mask(b) & hero_mask == 0)
            .take(PREFLOP_BOARDS)
            .collect();
        let range = LiveRange::new(weights, &hero);
        let (range, eval) = (&range, &self.eval);
        let sum = std::thread::scope(|s| {
            let workers: Vec<_> = boards
                .chunks(boards.len().div_ceil(threads))
                .map(|chunk| {
                    s.spawn(move || {
                        chunk.iter().fold(Tally::default(), |a, b| add(a, tally(&build(eval, b), hero, card_mask(b), range)))
                    })
                })
                .collect();
            workers.into_iter().map(|w| w.join().expect("worker panicked")).fold(Tally::default(), add)
        });
        Analysis::Preflop { eq_now: if sum.total > 0.0 { sum.equity() } else { 0.5 }, boards: boards.len() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::OnceLock;

    const BIN: &[u8] = include_bytes!("../data/static.bin");
    const JSON: &str = include_str!("../data/static.json");

    fn engine() -> &'static Engine {
        static E: OnceLock<Engine> = OnceLock::new();
        E.get_or_init(|| Engine::load(BIN, JSON).expect("table loads"))
    }

    const AAKK: [u8; 4] = [51, 50, 47, 46]; // As Ah Ks Kh

    #[test]
    fn load_rejects_corrupted_table() {
        let mut bad = BIN.to_vec();
        bad[1000] ^= 1;
        assert!(Engine::load(&bad, JSON).is_err());
        assert!(Engine::load(&BIN[..BIN.len() - 70], JSON).is_err());
    }

    #[test]
    fn preflop_matches_table_rows() {
        let e = engine();
        let rows = table::read(BIN, JSON).unwrap();
        for hand in [AAKK, [0, 5, 10, 15], [51, 47, 43, 39]] {
            let s = e.preflop(hand);
            let r = &rows[s.class_id as usize];
            assert_eq!(s.multiplicity, r.multiplicity);
            assert_eq!(s.eq_random, dequantize(r.eq_random_hu));
            assert_eq!(s.tiers, r.eq_vs_t.map(dequantize));
            assert_eq!(s.p_nuts_by_cat, r.p_nuts_by_cat.map(dequantize));
            let mut ranks = hand.map(|c| c >> 2);
            ranks.sort_unstable();
            assert_eq!(r.canon_cards.map(|c| c >> 2), ranks);
        }
    }

    #[test]
    fn top_range_sums_to_fraction_of_hands() {
        for x in [0.0, 0.05, 0.333, 0.75, 1.0] {
            let sum: f64 = engine().top_range(x).iter().map(|&w| f64::from(w)).sum();
            assert!((sum - x * HANDS as f64).abs() < 1.0, "{x}: {sum}");
        }
    }

    #[test]
    fn empty_board_agrees_with_eq_random() {
        let e = engine();
        let ones = vec![1.0f32; HANDS];
        for hand in [AAKK, [0, 5, 10, 15]] {
            let Analysis::Preflop { eq_now, boards } = e.analyze(hand, &[], &ones, 4) else { panic!("not preflop") };
            assert_eq!(boards, PREFLOP_BOARDS);
            // SE of a pooled equity over 2,000 boards is about sqrt(0.08 / 2000) = 0.0063; 3 SE < 0.02.
            let want = e.preflop(hand).eq_random;
            assert!((eq_now - want).abs() < 0.02, "{hand:?}: {eq_now} vs {want}");
        }
    }

    const VECTORS: &str = include_str!("../data/test_vectors.json");

    fn name(h: [u8; 4]) -> String {
        h.iter().map(|&c| format!("{}{}", "23456789TJQKA".as_bytes()[(c >> 2) as usize] as char, "cdhs".as_bytes()[(c & 3) as usize] as char)).collect()
    }

    /// Regenerates the fixture: `cargo test --release regenerate_vectors -- --ignored`.
    /// `comboId` is written equal to `handIndex`; the Vitest test checks it against the app's own id.
    #[test]
    #[ignore]
    fn regenerate_vectors() {
        let e = engine();
        let mut rng = rng::Rng(20261208);
        let mut out = Vec::new();
        for i in 0..50 {
            let hand: [u8; 4] = if i == 0 { AAKK } else { rng.cards() };
            let s = e.preflop(hand);
            let list = |v: &[f64]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",");
            let idx = canon::hand_index(hand);
            out.push(format!(
                "  {{\"hand\":\"{}\",\"comboId\":{idx},\"handIndex\":{idx},\"classId\":{},\"multiplicity\":{},\"eqRandom\":{},\"tiers\":[{}],\"pNuts\":{},\"pNutsByCat\":[{}]}}",
                name(hand), s.class_id, s.multiplicity, s.eq_random, list(&s.tiers), s.p_nuts, list(&s.p_nuts_by_cat)
            ));
        }
        std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/data/test_vectors.json"), format!("[\n{}\n]\n", out.join(",\n"))).unwrap();
    }

    #[test]
    fn test_vectors_match_engine() {
        let hands = VECTORS.split("{\"hand\":\"").skip(1);
        let mut n = 0;
        for chunk in hands {
            let cards: Vec<u8> = (0..4)
                .map(|i| {
                    let s = &chunk.as_bytes()[2 * i..2 * i + 2];
                    ((("23456789TJQKA".find(s[0] as char).unwrap() as u8) << 2) | "cdhs".find(s[1] as char).unwrap() as u8)
                })
                .collect();
            let hand: [u8; 4] = cards.try_into().unwrap();
            let field = |key: &str| -> &str {
                let rest = &chunk[chunk.find(&format!("\"{key}\":")).unwrap() + key.len() + 3..];
                rest[..rest.find([',', '}']).unwrap()].trim()
            };
            let s = e_preflop(hand);
            assert_eq!(field("handIndex").parse::<usize>().unwrap(), canon::hand_index(hand));
            assert_eq!(field("classId").parse::<u16>().unwrap(), s.class_id);
            assert_eq!(field("eqRandom").parse::<f64>().unwrap(), s.eq_random);
            n += 1;
        }
        assert_eq!(n, 50);
    }

    fn e_preflop(h: [u8; 4]) -> PreflopStats {
        engine().preflop(h)
    }

    #[test]
    fn invalid_inputs_are_errors() {
        let e = engine();
        let ones = vec![1.0f32; HANDS];
        assert!(e.try_analyze(AAKK, &[], &ones[1..], 1).is_err());
        assert!(e.try_analyze(AAKK, &[0, 1], &ones, 1).is_err());
        assert!(e.try_analyze(AAKK, &[0, 1, 2, 3, 4, 5], &ones, 1).is_err());
        assert!(e.try_analyze(AAKK, &[51, 0, 1], &ones, 1).is_err(), "board overlaps hero");
        assert!(e.try_analyze([1, 1, 2, 3], &[], &ones, 1).is_err());
        assert!(e.try_analyze([1, 2, 3, 52], &[], &ones, 1).is_err());
        let mut nan = ones.clone();
        nan[0] = f32::NAN;
        assert!(e.try_analyze(AAKK, &[], &nan, 1).is_err());
        assert!(e.try_preflop([5, 5, 6, 7]).is_err());
    }
}
