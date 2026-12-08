//! p_nuts_river and its category split (SPEC 3.5).
//!
//! Boards are sampled once; every hand clear of a board is scored against that board's nuts.
//! All accumulation is in integers, so the result is identical for any thread count.

use crate::{
    canon::{hand_index, Classes, CLASSES, HANDS},
    eval::Evaluator,
    pairtable::{build, card_mask, hand_pairs, omaha_strength},
    nuts::Nuts,
    rng,
    stats::{NutsStats, BATCHES},
};
use std::sync::atomic::{AtomicU64, Ordering};

/// Boards handed to a thread at a time (scheduling only; does not affect results).
const CHUNK: u64 = 4;

/// Four-way bucket of a 5-card strength: [straight, flush, full house or better, trips or lower].
pub fn category_of(strength: u16) -> u8 {
    match strength {
        ..=5853 => 3, // high card .. trips
        ..=5863 => 0, // straight
        ..=7140 => 1, // flush
        _ => 2,       // full house, quads, straight flush
    }
}

struct Hand {
    pairs: [u16; 6],
    mask: u64,
    class: u16,
}

/// Per-thread integer tallies.
struct Tally {
    /// Indexed class * BATCHES + batch.
    hits: Vec<u32>,
    pairs: Vec<u32>,
    cat: Vec<[u32; 4]>,
}

pub fn compute(eval: &Evaluator, classes: &Classes, boards: u64, seed: u64, threads: usize) -> NutsStats {
    let mut hands = Vec::with_capacity(HANDS);
    for a in 0..52u8 {
        for b in a + 1..52 {
            for c in b + 1..52 {
                for d in c + 1..52 {
                    let h = [a, b, c, d];
                    hands.push(Hand { pairs: hand_pairs(h), mask: card_mask(&h), class: classes.of_hand[hand_index(h)] });
                }
            }
        }
    }
    let next = AtomicU64::new(0);
    let work = || {
        let mut t = Tally { hits: vec![0; CLASSES * BATCHES], pairs: vec![0; CLASSES * BATCHES], cat: vec![[0; 4]; CLASSES] };
        loop {
            let start = next.fetch_add(CHUNK, Ordering::Relaxed);
            if start >= boards {
                return t;
            }
            for k in start..(start + CHUNK).min(boards) {
                let board = rng::board(seed, k);
                let bmask = card_mask(&board);
                let table = build(eval, &board);
                let nuts = Nuts::new(&table);
                let batch = (k % BATCHES as u64) as usize;
                for h in hands.iter().filter(|h| h.mask & bmask == 0) {
                    let s = omaha_strength(&table, &h.pairs);
                    let i = h.class as usize * BATCHES + batch;
                    t.pairs[i] += 1;
                    if s >= nuts.best_avoiding(h.mask) {
                        t.hits[i] += 1;
                        t.cat[h.class as usize][category_of(s) as usize] += 1;
                    }
                }
            }
        }
    };
    let tallies: Vec<Tally> = std::thread::scope(|sc| {
        let handles: Vec<_> = (0..threads.max(1)).map(|_| sc.spawn(&work)).collect();
        handles.into_iter().map(|h| h.join().expect("worker panicked")).collect()
    });

    let mut stats = NutsStats {
        boards,
        p_nuts: vec![0.0; CLASSES],
        by_cat: vec![[0.0; 4]; CLASSES],
        se: vec![0.0; CLASSES],
    };
    for c in 0..CLASSES {
        let mut hits = [0u64; BATCHES];
        let mut pairs = [0u64; BATCHES];
        let mut cat = [0u64; 4];
        for t in &tallies {
            for b in 0..BATCHES {
                hits[b] += t.hits[c * BATCHES + b] as u64;
                pairs[b] += t.pairs[c * BATCHES + b] as u64;
            }
            for (k, v) in cat.iter_mut().enumerate() {
                *v += t.cat[c][k] as u64;
            }
        }
        let total: u64 = pairs.iter().sum();
        if total == 0 {
            continue;
        }
        let total = total as f64;
        stats.p_nuts[c] = hits.iter().sum::<u64>() as f64 / total;
        stats.by_cat[c] = cat.map(|v| v as f64 / total);
        let est: Vec<f64> = (0..BATCHES).filter(|&b| pairs[b] > 0).map(|b| hits[b] as f64 / pairs[b] as f64).collect();
        if est.len() > 1 {
            let n = est.len() as f64;
            let mean = est.iter().sum::<f64>() / n;
            let var = est.iter().map(|e| (e - mean).powi(2)).sum::<f64>() / (n - 1.0);
            stats.se[c] = (var / n).sqrt();
        }
    }
    stats
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{canon::enumerate, pairtable::PairTable, rng::Rng};

    #[test]
    fn category_of_agrees_with_eval5_on_each_category() {
        let eval = Evaluator::new();
        // card = rank * 4 + suit, rank 0 = deuce. One hand per category, weakest first.
        let hands: [([u8; 5], u8); 9] = [
            ([0, 20, 41, 28, 12], 3),  // high card
            ([0, 1, 20, 41, 28], 3),   // pair
            ([0, 1, 8, 9, 40], 3),     // two pair
            ([0, 1, 2, 20, 41], 3),    // trips
            ([0, 5, 9, 13, 16], 0),    // straight
            ([3, 11, 23, 31, 43], 1),  // flush
            ([0, 1, 2, 4, 5], 2),      // full house
            ([0, 1, 2, 3, 20], 2),     // quads
            ([0, 4, 8, 12, 16], 2),    // straight flush
        ];
        for (cards, bucket) in hands {
            assert_eq!(category_of(eval.eval5(cards)), bucket, "{cards:?}");
        }
        for (s, bucket) in [(1, 3), (5853, 3), (5854, 0), (5863, 0), (5864, 1), (7140, 1), (7141, 2), (7462, 2)] {
            assert_eq!(category_of(s), bucket, "{s}");
        }
    }

    #[test]
    fn band_edges_hold_in_the_evaluator() {
        let eval = Evaluator::new();
        let wheel_sf = eval.eval5([0, 4, 8, 12, 48]);
        assert_eq!(wheel_sf, 7453, "lowest straight flush");
        assert_eq!(eval.eval5([32, 36, 40, 44, 48]), 7462, "royal flush");
        // wheel straight is the weakest straight, ace-high straight the strongest.
        assert_eq!(eval.eval5([0, 5, 9, 13, 48]), 5854);
        assert_eq!(eval.eval5([32, 37, 41, 45, 48]), 5863);
        // weakest flush 7-5-4-3-2 and strongest non-straight flush A K Q J 9.
        assert_eq!(eval.eval5([20 | 3, 12 | 3, 8 | 3, 4 | 3, 0 | 3]), 5864);
        assert_eq!(eval.eval5([48 | 3, 44 | 3, 40 | 3, 36 | 3, 28 | 3]), 7140);
        // weakest full house 2-2-2-3-3 and strongest quads kicker.
        assert_eq!(eval.eval5([0, 1, 2, 4, 5]), 7141);
        assert_eq!(eval.eval5([48, 49, 50, 51, 44]), 7452);
        // strongest two pair and weakest trips.
        assert_eq!(eval.eval5([48, 49, 44, 45, 40]), 4995);
        assert_eq!(eval.eval5([0, 1, 2, 4, 8]), 4996);
        assert_eq!(eval.eval5([48, 49, 50, 44, 40]), 5853);
    }

    /// Nuts as decided by the method vs a search over every opponent hand.
    fn brute_is_nuts(eval: &Evaluator, hero: [u8; 4], board: [u8; 5]) -> bool {
        let hs = eval.omaha_brute(hero, board);
        let free: Vec<u8> = (0..52).filter(|c| !board.contains(c) && !hero.contains(c)).collect();
        let n = free.len();
        for a in 0..n {
            for b in a + 1..n {
                for c in b + 1..n {
                    for d in c + 1..n {
                        if eval.omaha_brute([free[a], free[b], free[c], free[d]], board) > hs {
                            return false;
                        }
                    }
                }
            }
        }
        true
    }

    #[test]
    fn nuts_decision_matches_brute_force_on_400_pairs() {
        let eval = Evaluator::new();
        let mut rng = Rng(11);
        let mut nuts_seen = 0;
        for i in 0..400 {
            let board: [u8; 5] = rng.cards();
            let table: PairTable = build(&eval, &board);
            let nuts = Nuts::new(&table);
            let hero: [u8; 4] = if i % 2 == 0 {
                let c: [u8; 9] = rng.cards();
                if c[5..].iter().any(|x| board.contains(x)) || board.iter().any(|x| c[..4].contains(x)) {
                    // draw four free cards instead
                    let free: Vec<u8> = (0..52).filter(|x| !board.contains(x)).collect();
                    let mut f = free;
                    std::array::from_fn(|_| f.swap_remove(rng.below(f.len())))
                } else {
                    [c[0], c[1], c[2], c[3]]
                }
            } else {
                // hero holds the nut pair's cards, plus two random free cards.
                let mut free: Vec<u8> = (0..52).filter(|x| !board.contains(x)).collect();
                let (best_pair, _) = {
                    let mut best = (0u8, 0u8);
                    let mut bs = 0;
                    for hi in 1..52u8 {
                        for lo in 0..hi {
                            let s = table[crate::pairtable::pair_index(lo, hi)];
                            if s > bs {
                                bs = s;
                                best = (lo, hi);
                            }
                        }
                    }
                    (best, bs)
                };
                free.retain(|&x| x != best_pair.0 && x != best_pair.1);
                let x = free.swap_remove(rng.below(free.len()));
                let y = free.swap_remove(rng.below(free.len()));
                [best_pair.0, best_pair.1, x, y]
            };
            let method = nuts.is_nuts(omaha_strength(&table, &hand_pairs(hero)), hero);
            assert_eq!(method, brute_is_nuts(&eval, hero, board), "hero {hero:?} board {board:?}");
            nuts_seen += method as u32;
        }
        assert!(nuts_seen > 20, "test must exercise real nuts, saw {nuts_seen}");
    }

    #[test]
    fn deterministic_across_threads_and_repeats() {
        let eval = Evaluator::new();
        let classes = enumerate();
        let a = compute(&eval, &classes, 30, 5, 1);
        let b = compute(&eval, &classes, 30, 5, 3);
        let c = compute(&eval, &classes, 30, 5, 3);
        for other in [&b, &c] {
            assert_eq!(a.p_nuts, other.p_nuts);
            assert_eq!(a.by_cat, other.by_cat);
            assert_eq!(a.se, other.se);
        }
    }

    #[test]
    fn sums_ranges_and_sanity() {
        let eval = Evaluator::new();
        let classes = enumerate();
        let s = compute(&eval, &classes, 100, 6, 4);
        let mut weighted = 0.0;
        let mut total = 0.0;
        for (c, class) in classes.list.iter().enumerate() {
            let sum: f64 = s.by_cat[c].iter().sum();
            assert!((sum - s.p_nuts[c]).abs() < 1e-12, "class {c}");
            assert!((0.0..=1.0).contains(&s.p_nuts[c]) && s.by_cat[c].iter().all(|v| (0.0..=1.0).contains(v)));
            assert!(s.se[c] >= 0.0);
            weighted += s.p_nuts[c] * class.multiplicity as f64;
            total += class.multiplicity as f64;
        }
        println!("weighted mean p_nuts over 100 boards: {}", weighted / total);
        assert!(weighted / total > 0.0 && weighted / total < 1.0);
    }

    #[test]
    fn se_is_honest() {
        let eval = Evaluator::new();
        let classes = enumerate();
        let runs: Vec<NutsStats> = (0..30).map(|i| compute(&eval, &classes, 100, 1000 + i, 4)).collect();
        // Three classes with a middling probability in the first run.
        let mid: Vec<usize> = (0..CLASSES).filter(|&c| (0.02..0.6).contains(&runs[0].p_nuts[c])).collect();
        let picks: Vec<usize> = (0..3).filter_map(|i| mid.get(i * mid.len() / 3).copied()).collect();
        assert!(picks.len() >= 2, "need middling classes, got {picks:?}");
        for c in picks {
            let est: Vec<f64> = runs.iter().map(|r| r.p_nuts[c]).collect();
            let mean = est.iter().sum::<f64>() / 30.0;
            let spread = (est.iter().map(|e| (e - mean).powi(2)).sum::<f64>() / 29.0).sqrt();
            let se = runs.iter().map(|r| r.se[c]).sum::<f64>() / 30.0;
            println!("class {c}: spread {spread:.5} reported se {se:.5}");
            assert!(spread < se * 1.5 && se < spread * 1.5, "class {c}: spread {spread} se {se}");
        }
    }
}
