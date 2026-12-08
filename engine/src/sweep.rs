//! Whole-range sweep with exact card removal (SPEC 4.3).
//!
//! Opponent weight compatible with hero hand H, for any opponent set A, is
//! `sum over subsets S of H of (-1)^|S| x weight(hands of A containing all of S)`.
//! Accumulators per card, pair and triple (plus the total) hold those sums; hands are inserted in
//! strength order, so one pass gives every hero hand its `below`, `tied` and `total`.

use crate::{
    canon::HANDS,
    eval::{Evaluator, STRENGTHS},
    pairtable::{self, card_mask, PairTable},
    Tally,
};
use std::collections::HashMap;

const TRIPLES: usize = 22_100;

#[derive(Clone, Copy)]
struct Entry {
    cards: [u8; 4], // ascending
    index: u32,
}

/// Per-thread scratch. Reuse one across boards: allocating it is megabytes per call.
pub struct Sweeper {
    total: f64,
    card: [f64; 52],
    pair: [f64; pairtable::PAIRS],
    triple: Vec<f64>,
    c2: [usize; 52],
    c3: [usize; 52],
    c4: [usize; 52],
    items: Vec<(u16, Entry)>,
    sorted: Vec<Entry>,
}

impl Sweeper {
    pub fn new() -> Self {
        let c = |n: usize, k: usize| (0..k).fold(1, |r, i| r * n.saturating_sub(i) / (i + 1));
        Sweeper {
            total: 0.0,
            card: [0.0; 52],
            pair: [0.0; pairtable::PAIRS],
            triple: vec![0.0; TRIPLES],
            c2: std::array::from_fn(|n| c(n, 2)),
            c3: std::array::from_fn(|n| c(n, 3)),
            c4: std::array::from_fn(|n| c(n, 4)),
            items: Vec::new(),
            sorted: Vec::new(),
        }
    }

    /// `sweep_river` reusing this scratch.
    pub fn river(&mut self, eval: &Evaluator, board: [u8; 5], hero_weights: &[f32], opp_weights: &[f32], out: &mut [Tally]) {
        assert!(hero_weights.len() == HANDS && opp_weights.len() == HANDS && out.len() == HANDS);
        let table = pairtable::build(eval, &board);
        self.sweep(&table, card_mask(&board), hero_weights, opp_weights, out);
    }

    fn pair_slots(&self, [a, b, c, d]: [u8; 4]) -> [usize; 6] {
        let p = |x: u8, y: u8| self.c2[y as usize] + x as usize;
        [p(a, b), p(a, c), p(a, d), p(b, c), p(b, d), p(c, d)]
    }

    fn triple_slots(&self, [a, b, c, d]: [u8; 4]) -> [usize; 4] {
        let t = |x: u8, y: u8, z: u8| x as usize + self.c2[y as usize] + self.c3[z as usize];
        [t(a, b, c), t(a, b, d), t(a, c, d), t(b, c, d)]
    }

    fn insert(&mut self, cards: [u8; 4], w: f64) {
        self.total += w;
        for c in cards {
            self.card[c as usize] += w;
        }
        for s in self.pair_slots(cards) {
            self.pair[s] += w;
        }
        for s in self.triple_slots(cards) {
            self.triple[s] += w;
        }
    }

    /// Inserted weight sharing no card with `cards`, without the own-hand term.
    fn compatible(&self, cards: [u8; 4]) -> f64 {
        let singles: f64 = cards.iter().map(|&c| self.card[c as usize]).sum();
        let pairs: f64 = self.pair_slots(cards).iter().map(|&s| self.pair[s]).sum();
        let triples: f64 = self.triple_slots(cards).iter().map(|&s| self.triple[s]).sum();
        self.total - singles + pairs - triples
    }

    fn sweep(&mut self, table: &PairTable, board: u64, hero_w: &[f32], opp_w: &[f32], out: &mut [Tally]) {
        out.fill(Tally::default());
        self.total = 0.0;
        self.card.fill(0.0);
        self.pair.fill(0.0);
        self.triple.fill(0.0);

        // Strength of every live hand, bucketed by a counting sort.
        let free: Vec<u8> = (0..52u8).filter(|&c| board & (1 << c) == 0).collect();
        self.items.clear();
        let mut count = vec![0u32; STRENGTHS as usize + 2];
        for (i, &a) in free.iter().enumerate() {
            for (j, &b) in free.iter().enumerate().skip(i + 1) {
                let ab = table[self.c2[b as usize] + a as usize];
                for (k, &c) in free.iter().enumerate().skip(j + 1) {
                    let pc = |x: u8| table[self.c2[c as usize] + x as usize];
                    let abc = ab.max(pc(a)).max(pc(b));
                    let base = a as usize + self.c2[b as usize] + self.c3[c as usize];
                    for &d in &free[k + 1..] {
                        let index = base + self.c4[d as usize];
                        if hero_w[index] == 0.0 && opp_w[index] == 0.0 {
                            continue;
                        }
                        let pd = |x: u8| table[self.c2[d as usize] + x as usize];
                        let s = abc.max(pd(a)).max(pd(b)).max(pd(c));
                        count[s as usize + 1] += 1;
                        self.items.push((s, Entry { cards: [a, b, c, d], index: index as u32 }));
                    }
                }
            }
        }
        for s in 1..count.len() {
            count[s] += count[s - 1];
        }
        let start = count.clone(); // start[s] = first slot of strength s
        self.sorted.clear();
        self.sorted.resize(self.items.len(), Entry { cards: [0; 4], index: 0 });
        for &(s, e) in &self.items {
            self.sorted[count[s as usize] as usize] = e;
            count[s as usize] += 1;
        }

        for s in 0..=STRENGTHS as usize {
            let level = start[s] as usize..start[s + 1] as usize;
            if level.is_empty() {
                continue;
            }
            for n in level.clone() {
                let e = self.sorted[n];
                if hero_w[e.index as usize] > 0.0 {
                    out[e.index as usize].below = self.compatible(e.cards);
                }
            }
            for n in level.clone() {
                let e = self.sorted[n];
                let w = f64::from(opp_w[e.index as usize]);
                if w > 0.0 {
                    self.insert(e.cards, w);
                }
            }
            for n in level {
                let e = self.sorted[n];
                let h = e.index as usize;
                if hero_w[h] > 0.0 {
                    // Own-hand term (S = all four cards): in the inserted set only if hero's hand has opp weight.
                    let at_or_below = self.compatible(e.cards) + f64::from(opp_w[h]);
                    out[h].tied = at_or_below - out[h].below;
                }
            }
        }
        for n in 0..self.sorted.len() {
            let e = self.sorted[n];
            let h = e.index as usize;
            if hero_w[h] > 0.0 {
                out[h].total = self.compatible(e.cards) + f64::from(opp_w[h]);
            }
        }
    }
}

/// One `Tally` per hand index for hero hands with nonzero weight; zero elsewhere.
pub fn sweep_river(eval: &Evaluator, board: [u8; 5], hero_weights: &[f32], opp_weights: &[f32], out: &mut [Tally]) {
    Sweeper::new().river(eval, board, hero_weights, opp_weights, out);
}

impl Default for Sweeper {
    fn default() -> Self {
        Self::new()
    }
}

/// Per hero hand index, `(won, W)` summed over runouts, `won = below + 0.5 x tied`; pooled equity is
/// `won / W`. For a flop (3 cards) each runout is `[turn, river]`; for a turn (4 cards) only
/// `runout[0]` (the river) is used. Hero hands touching a runout get nothing from it.
pub fn sweep_runouts(
    eval: &Evaluator,
    board: &[u8],
    runouts: &[[u8; 2]],
    hero_weights: &[f32],
    opp_weights: &[f32],
    threads: usize,
) -> Vec<(f64, f64)> {
    assert!(board.len() == 3 || board.len() == 4, "board needs 3 or 4 cards");
    assert!(hero_weights.len() == HANDS && opp_weights.len() == HANDS);
    let chunk = runouts.len().div_ceil(threads.max(1)).max(1);
    let parts: Vec<Vec<(f64, f64)>> = std::thread::scope(|scope| {
        let workers: Vec<_> = runouts
            .chunks(chunk)
            .map(|runs| {
                scope.spawn(move || {
                    let mut sweeper = Sweeper::new();
                    let mut tallies = vec![Tally::default(); HANDS];
                    let mut sums = vec![(0.0, 0.0); HANDS];
                    let mut turn_tables: HashMap<u8, PairTable> = HashMap::new();
                    let base_table = (board.len() == 4).then(|| pairtable::build(eval, board));
                    for r in runs {
                        let (table, full) = match &base_table {
                            Some(t) => {
                                let turn = [board[0], board[1], board[2], board[3]];
                                (pairtable::add_river(eval, t, turn, r[0]), [turn[0], turn[1], turn[2], turn[3], r[0]])
                            }
                            None => {
                                let turn = [board[0], board[1], board[2], r[0]];
                                let t = turn_tables.entry(r[0]).or_insert_with(|| pairtable::build(eval, &turn));
                                (pairtable::add_river(eval, t, turn, r[1]), [turn[0], turn[1], turn[2], turn[3], r[1]])
                            }
                        };
                        sweeper.sweep(&table, card_mask(&full), hero_weights, opp_weights, &mut tallies);
                        for (s, t) in sums.iter_mut().zip(&tallies) {
                            s.0 += t.below + 0.5 * t.tied;
                            s.1 += t.total;
                        }
                    }
                    sums
                })
            })
            .collect();
        workers.into_iter().map(|w| w.join().expect("worker panicked")).collect()
    });
    let mut sums = vec![(0.0, 0.0); HANDS];
    for part in parts {
        for (s, p) in sums.iter_mut().zip(part) {
            s.0 += p.0;
            s.1 += p.1;
        }
    }
    sums
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{canon::hand_index, rng::Rng};

    fn random_hands(rng: &mut Rng, board: &[u8], n: usize) -> Vec<[u8; 4]> {
        let free: Vec<u8> = (0..52).filter(|c| !board.contains(c)).collect();
        (0..n)
            .map(|_| {
                let mut deck = free.clone();
                std::array::from_fn(|_| deck.swap_remove(rng.below(deck.len())))
            })
            .collect()
    }

    fn weights(hands: &[[u8; 4]], rng: &mut Rng) -> Vec<f32> {
        let mut w = vec![0.0f32; HANDS];
        for &h in hands {
            w[hand_index(h)] = (1 + rng.below(8)) as f32 * 0.25; // exact in f32
        }
        w
    }

    /// Direct double loop with an explicit shared-card check; one Tally per live hero, in order.
    fn reference(eval: &Evaluator, board: [u8; 5], heroes: &[[u8; 4]], hero_w: &[f32], opp_w: &[f32], opps: &[[u8; 4]]) -> Vec<Tally> {
        let mut seen = std::collections::HashSet::new(); // random lists may repeat a hand
        let opp: Vec<_> = opps
            .iter()
            .filter(|&&o| seen.insert(hand_index(o)))
            .filter(|&&o| opp_w[hand_index(o)] > 0.0 && !o.iter().any(|c| board.contains(c)))
            .map(|&o| (o, eval.omaha_brute(o, board), f64::from(opp_w[hand_index(o)])))
            .collect();
        heroes
            .iter()
            .filter(|&&h| hero_w[hand_index(h)] > 0.0)
            .map(|&h| {
                let s = eval.omaha_brute(h, board);
                let mut t = Tally::default();
                for &(o, so, w) in &opp {
                    if o.iter().any(|c| h.contains(c)) {
                        continue;
                    }
                    t.total += w;
                    if so < s {
                        t.below += w;
                    } else if so == s {
                        t.tied += w;
                    }
                }
                t
            })
            .collect()
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0)
    }

    fn check_river(eval: &Evaluator, board: [u8; 5], heroes: &[[u8; 4]], opps: &[[u8; 4]], hw: &[f32], ow: &[f32]) {
        let mut out = vec![Tally::default(); HANDS];
        sweep_river(eval, board, hw, ow, &mut out);
        let live: Vec<[u8; 4]> = heroes.iter().copied().filter(|&h| hw[hand_index(h)] > 0.0).collect();
        for (h, want) in live.iter().zip(reference(eval, board, heroes, hw, ow, opps)) {
            let got = out[hand_index(*h)];
            assert!(
                close(got.below, want.below) && close(got.tied, want.tied) && close(got.total, want.total),
                "{got:?} vs {want:?}"
            );
        }
    }

    #[test]
    fn matches_brute_force_on_200_random_river_boards() {
        let eval = Evaluator::new();
        let mut rng = Rng(9);
        for _ in 0..200 {
            let board: [u8; 5] = rng.cards();
            let heroes = random_hands(&mut rng, &board, 500);
            let opps = random_hands(&mut rng, &board, 5000);
            let (hw, ow) = (weights(&heroes, &mut rng), weights(&opps, &mut rng));
            check_river(&eval, board, &heroes, &opps, &hw, &ow);
        }
    }

    #[test]
    fn removal_changes_the_answer() {
        let eval = Evaluator::new();
        let board = [0, 5, 10, 15, 20];
        // Opponents all hold an ace; hero holds two of the four aces.
        let hero = [51, 50, 8, 13];
        let opps: Vec<[u8; 4]> = (0..52u8)
            .flat_map(|a| (a + 1..52).flat_map(move |b| (b + 1..52).flat_map(move |c| (c + 1..52).map(move |d| [a, b, c, d]))))
            .filter(|h| h.iter().any(|&c| c >= 48) && h.iter().all(|c| !board.contains(c)))
            .collect();
        let (hw, ow) = (weights(&[hero], &mut Rng(1)), weights(&opps, &mut Rng(2)));
        check_river(&eval, board, &[hero], &opps, &hw, &ow);
        let mut out = vec![Tally::default(); HANDS];
        sweep_river(&eval, board, &hw, &ow, &mut out);
        let naive: f64 = opps.iter().map(|h| f64::from(ow[hand_index(*h)])).sum();
        assert!(out[hand_index(hero)].total < naive - 1.0, "removal had no effect");
    }

    #[test]
    fn turn_runouts_equal_sum_of_rivers() {
        let eval = Evaluator::new();
        let mut rng = Rng(5);
        for _ in 0..5 {
            let turn: [u8; 4] = rng.cards();
            let heroes = random_hands(&mut rng, &turn, 20);
            let opps = random_hands(&mut rng, &turn, 300);
            let (hw, ow) = (weights(&heroes, &mut rng), weights(&opps, &mut rng));
            let rivers: Vec<[u8; 2]> = (0..52u8).filter(|c| !turn.contains(c)).map(|r| [r, 0]).collect();
            let got = sweep_runouts(&eval, &turn, &rivers, &hw, &ow, 2);
            let mut want = vec![(0.0, 0.0); heroes.len()];
            for r in &rivers {
                let board = [turn[0], turn[1], turn[2], turn[3], r[0]];
                for (i, h) in heroes.iter().enumerate() {
                    if h.contains(&r[0]) || hw[hand_index(*h)] == 0.0 {
                        continue;
                    }
                    let t = reference(&eval, board, &[*h], &hw, &ow, &opps)[0];
                    want[i].0 += t.below + 0.5 * t.tied;
                    want[i].1 += t.total;
                }
            }
            for (h, w) in heroes.iter().zip(want) {
                let g = got[hand_index(*h)];
                assert!(close(g.0, w.0) && close(g.1, w.1), "{g:?} vs {w:?}");
            }
        }
    }

    #[test]
    fn flop_runouts_equal_sum_of_rivers() {
        let eval = Evaluator::new();
        let mut rng = Rng(6);
        let flop: [u8; 3] = rng.cards();
        let hero = random_hands(&mut rng, &flop, 1)[0];
        let opps = random_hands(&mut rng, &flop, 200);
        let (hw, ow) = (weights(&[hero], &mut rng), weights(&opps, &mut rng));
        let runs: Vec<[u8; 2]> = (0..30)
            .map(|_| loop {
                let r: [u8; 2] = rng.cards();
                if !r.iter().any(|c| flop.contains(c) || hero.contains(c)) {
                    break r;
                }
            })
            .collect();
        let got = sweep_runouts(&eval, &flop, &runs, &hw, &ow, 3)[hand_index(hero)];
        let mut want = (0.0, 0.0);
        for r in &runs {
            let board = [flop[0], flop[1], flop[2], r[0], r[1]];
            let t = reference(&eval, board, &[hero], &hw, &ow, &opps)[0];
            want = (want.0 + t.below + 0.5 * t.tied, want.1 + t.total);
        }
        assert!(close(got.0, want.0) && close(got.1, want.1), "{got:?} vs {want:?}");
    }

    #[test]
    fn identical_strengths_all_tie() {
        // Suit-3 broadway board; hands of suit 0-2 cards ranked 2,3,4,5 all play the same high card hand.
        let eval = Evaluator::new();
        let board = [51, 47, 43, 39, 35];
        let hands: Vec<[u8; 4]> = (0..81usize)
            .map(|n| [n % 3, 4 + n / 3 % 3, 8 + n / 9 % 3, 12 + n / 27 % 3].map(|c| c as u8))
            .collect();
        let mut w = vec![0.0f32; HANDS];
        for &h in &hands {
            w[hand_index(h)] = 1.0;
        }
        let mut out = vec![Tally::default(); HANDS];
        sweep_river(&eval, board, &w, &w, &mut out);
        for &h in &hands {
            let t = out[hand_index(h)];
            assert!(t.total > 0.0 && t.tied == t.total && t.below == 0.0, "{t:?}");
        }
    }
}
