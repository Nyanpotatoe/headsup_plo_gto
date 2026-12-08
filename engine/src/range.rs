//! Hero hand against a weighted range (SPEC 4.3 first paragraph, SPEC 5).

use crate::canon::HANDS;
use crate::eval::Evaluator;
use crate::pairtable::{add_river, build, card_mask, hand_pairs, omaha_strength, PairTable};
use crate::Tally;
use std::collections::HashMap;

pub struct Opponent {
    pub pairs: [u16; 6],
    pub mask: u64,
    pub weight: f32,
}

/// The nonzero-weight hands clear of the dead cards, built once per hero/flop.
pub struct LiveRange {
    pub hands: Vec<Opponent>,
}

impl LiveRange {
    /// `weights` has length `HANDS`, indexed by `canon::hand_index`.
    pub fn new(weights: &[f32], dead: &[u8]) -> Self {
        assert_eq!(weights.len(), HANDS, "weights must have one entry per hand");
        let dead_mask = card_mask(dead);
        let mut hands = Vec::new();
        let mut index = 0; // colex order: the loops below visit hands in hand_index order
        for d in 3..52u8 {
            for c in 2..d {
                for b in 1..c {
                    for a in 0..b {
                        let weight = weights[index];
                        index += 1;
                        let mask = card_mask(&[a, b, c, d]);
                        if weight > 0.0 && mask & dead_mask == 0 {
                            hands.push(Opponent { pairs: hand_pairs([a, b, c, d]), mask, weight });
                        }
                    }
                }
            }
        }
        debug_assert_eq!(index, HANDS);
        LiveRange { hands }
    }
}

/// All (turn, river) completions of a flop: 990 with a hero hand dead.
pub fn runouts(hero: [u8; 4], flop: [u8; 3]) -> Vec<[u8; 2]> {
    let deck: Vec<u8> = (0..52).filter(|c| !hero.contains(c) && !flop.contains(c)).collect();
    let mut out = Vec::new();
    for (i, &turn) in deck.iter().enumerate() {
        out.extend(deck[i + 1..].iter().map(|&river| [turn, river]));
    }
    out
}

/// One hero hand against the range on one complete board, given by its pair table.
/// Opponents touching the runout or hero are skipped, whatever their weight.
pub fn tally(table: &PairTable, hero: [u8; 4], runout_mask: u64, range: &LiveRange) -> Tally {
    let own = omaha_strength(table, &hand_pairs(hero));
    let blocked = runout_mask | card_mask(&hero);
    let mut t = Tally::default();
    for o in &range.hands {
        if o.mask & blocked != 0 {
            continue;
        }
        let theirs = omaha_strength(table, &o.pairs);
        let w = f64::from(o.weight);
        t.total += w;
        if theirs < own {
            t.below += w;
        } else if theirs == own {
            t.tied += w;
        }
    }
    t
}

/// Pair table of `board` + `runout` (board 3 + runout 2, 4 + 1, or 5 + 0), reusing the turn table.
pub fn board_table(eval: &Evaluator, board: &[u8], runout: &[u8], cache: &mut HashMap<u8, PairTable>) -> PairTable {
    match (board.len(), runout.len()) {
        (3, 2) => {
            let turn = [board[0], board[1], board[2], runout[0]];
            let base = cache.entry(runout[0]).or_insert_with(|| build(eval, &turn));
            add_river(eval, base, turn, runout[1])
        }
        (4, 1) => {
            let turn = [board[0], board[1], board[2], board[3]];
            let base = cache.entry(255).or_insert_with(|| build(eval, &turn));
            add_river(eval, base, turn, runout[0])
        }
        (5, 0) => build(eval, board),
        _ => panic!("board and runout must make 5 cards"),
    }
}

pub struct Equity {
    /// Weighted by live opponent weight W(rho) = `total` (SPEC 5).
    pub pooled: f64,
    /// One tally per runout, in input order.
    pub per_runout: Vec<Tally>,
}

/// `board` has 3, 4 or 5 cards and each runout completes it to 5.
pub fn equity<R: AsRef<[u8]> + Sync>(
    eval: &Evaluator,
    hero: [u8; 4],
    board: &[u8],
    runouts: &[R],
    range: &LiveRange,
    threads: usize,
) -> Equity {
    let per_runout: Vec<Tally> = std::thread::scope(|scope| {
        let workers: Vec<_> = runouts
            .chunks(runouts.len().div_ceil(threads).max(1))
            .map(|chunk| {
                scope.spawn(move || {
                    let mut cache = HashMap::new();
                    chunk
                        .iter()
                        .map(|r| {
                            let r = r.as_ref();
                            let table = board_table(eval, board, r, &mut cache);
                            tally(&table, hero, card_mask(r), range)
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        workers.into_iter().flat_map(|w| w.join().expect("worker panicked")).collect()
    });
    let sum = per_runout.iter().fold(Tally::default(), |a, t| Tally {
        below: a.below + t.below,
        tied: a.tied + t.tied,
        total: a.total + t.total,
    });
    Equity { pooled: sum.equity(), per_runout }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::canon::hand_index;
    use crate::rng::Rng;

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

    #[test]
    fn live_range_skips_dead_and_zero_weight() {
        let w = weights(|h| if h.contains(&50) && h.contains(&51) { 2.0 } else { 0.0 });
        let live = LiveRange::new(&w, &[0, 50]);
        assert!(live.hands.is_empty());
        let live = LiveRange::new(&w, &[0]);
        assert_eq!(live.hands.len(), 1176); // C(49,2): pairs from the other cards besides 50, 51 and 0
        assert!(live.hands.iter().all(|o| o.weight == 2.0 && o.mask & 1 == 0));
    }

    #[test]
    fn pooled_equity_matches_a_direct_count() {
        let eval = Evaluator::new();
        let (hero, flop) = ([0, 5, 10, 15], [20, 25, 30]);
        let dead = [0, 5, 10, 15, 20, 25, 30];
        let w = weights(|h| if h.contains(&50) && h.contains(&51) { 1.0 } else { 0.0 });
        let live = LiveRange::new(&w, &dead);
        let all = runouts(hero, flop);
        assert_eq!(all.len(), 990);
        let got = equity(&eval, hero, &flop, &all, &live, 3);
        let (mut won, mut total) = (0.0, 0.0);
        let deck: Vec<u8> = (0..50).filter(|c| !dead.contains(c)).collect();
        for (k, r) in all.iter().enumerate() {
            let (mut rw, mut rt, mut rtie) = (0.0, 0.0, 0.0);
            for (i, &c) in deck.iter().enumerate() {
                for &d in &deck[i + 1..] {
                    if r.iter().any(|x| [c, d, 50, 51].contains(x)) {
                        continue;
                    }
                    let board = [flop[0], flop[1], flop[2], r[0], r[1]];
                    let mine = eval.omaha_brute(hero, board);
                    let theirs = eval.omaha_brute([50, 51, c, d], board);
                    if mine > theirs {
                        rw += 1.0;
                    } else if mine == theirs {
                        rtie += 1.0;
                    }
                    rt += 1.0;
                }
            }
            assert_eq!(got.per_runout[k], Tally { below: rw, tied: rtie, total: rt });
            won += rw + 0.5 * rtie;
            total += rt;
        }
        assert!((got.pooled - won / total).abs() < 1e-9, "{} vs {}", got.pooled, won / total);
    }

    #[test]
    fn turn_table_cache_equals_full_builds() {
        let eval = Evaluator::new();
        let mut rng = Rng(5);
        for _ in 0..20 {
            let c: [u8; 7] = rng.cards();
            let (hero, flop) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6]]);
            let w = weights(|h| if h[0] % 3 == 0 || h[3] % 5 == 0 { 1.0 + f32::from(h[1] % 4) } else { 0.0 });
            let live = LiveRange::new(&w, &c);
            let all = runouts(hero, flop);
            let sample: Vec<[u8; 2]> = all.iter().step_by(7).copied().collect();
            let cached = equity(&eval, hero, &flop, &sample, &live, 2);
            let mut sum = Tally::default();
            for (r, t) in sample.iter().zip(&cached.per_runout) {
                let table = build(&eval, &[flop[0], flop[1], flop[2], r[0], r[1]]);
                let full = tally(&table, hero, card_mask(r), &live);
                assert_eq!(full, *t);
                sum = Tally { below: sum.below + full.below, tied: sum.tied + full.tied, total: sum.total + full.total };
            }
            assert_eq!(cached.pooled, sum.equity());
        }
    }
}
