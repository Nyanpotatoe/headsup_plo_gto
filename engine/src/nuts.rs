//! Nuts and nut rank (SPEC 4.2).

use crate::pairtable::{card_mask, PairTable, PAIRS};

/// The free pairs of one complete board, strongest first. Built once per board.
pub struct Nuts {
    /// (strength, card mask of the pair).
    pairs: Vec<(u16, u64)>,
}

impl Nuts {
    pub fn new(table: &PairTable) -> Self {
        let mut pairs = Vec::with_capacity(1081);
        let mut index = 0;
        for high in 1..52u8 {
            for low in 0..high {
                if table[index] > 0 {
                    pairs.push((table[index], card_mask(&[low, high])));
                }
                index += 1;
            }
        }
        debug_assert!(index == PAIRS);
        pairs.sort_by(|a, b| b.0.cmp(&a.0));
        Nuts { pairs }
    }

    /// Best strength of a pair touching no card in `dead_mask` (0 if none).
    pub fn best_avoiding(&self, dead_mask: u64) -> u16 {
        self.pairs.iter().find(|p| p.1 & dead_mask == 0).map_or(0, |p| p.0)
    }

    /// Nut strength with nothing removed.
    pub fn nut_strength(&self) -> u16 {
        self.pairs.first().map_or(0, |p| p.0)
    }

    /// Hero holds the nuts, with hero's own cards removed (SPEC 4.2).
    pub fn is_nuts(&self, hero_strength: u16, hero: [u8; 4]) -> bool {
        hero_strength >= self.best_avoiding(card_mask(&hero))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{eval::Evaluator, pairtable::build, rng::Rng};

    const TRIPLES: [[usize; 3]; 10] =
        [[0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 2, 3], [0, 2, 4], [0, 3, 4], [1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4]];

    #[test]
    fn best_avoiding_matches_direct_search_on_10000_boards() {
        let eval = Evaluator::new();
        let mut rng = Rng(8);
        for _ in 0..10_000 {
            let c: [u8; 9] = rng.cards();
            let (board, hero) = (&c[..5], &c[5..]);
            let nuts = Nuts::new(&build(&eval, board));
            let mut best = 0;
            for hi in 1..52u8 {
                for lo in 0..hi {
                    if c.contains(&hi) || c.contains(&lo) {
                        continue;
                    }
                    for t in TRIPLES {
                        best = best.max(eval.eval5([lo, hi, board[t[0]], board[t[1]], board[t[2]]]));
                    }
                }
            }
            assert_eq!(nuts.best_avoiding(card_mask(hero)), best);
        }
    }

    #[test]
    fn best_pair_is_the_best_hand() {
        let eval = Evaluator::new();
        let mut rng = Rng(9);
        for _ in 0..100 {
            let board: [u8; 5] = rng.cards();
            let free: Vec<u8> = (0..52).filter(|c| !board.contains(c)).collect();
            let n = free.len();
            let mut best = 0;
            for a in 0..n {
                for b in a + 1..n {
                    for c in b + 1..n {
                        for d in c + 1..n {
                            best = best.max(eval.omaha_brute([free[a], free[b], free[c], free[d]], board));
                        }
                    }
                }
            }
            assert_eq!(Nuts::new(&build(&eval, &board)).nut_strength(), best);
        }
    }

    // As Ks Qs 7d 2c. Card = rank * 4 + suit, spades are suit 3.
    const BOARD: [u8; 5] = [51, 47, 43, 21, 0];

    #[test]
    fn hero_is_the_nuts_only_with_removal() {
        let eval = Evaluator::new();
        let nuts = Nuts::new(&build(&eval, &BOARD));
        // Js 9s 3d 4d: flush AKQJ9. The royal (Js Ts) is blocked by hero's Js.
        let hero = [39, 31, 5, 9];
        let s = eval.omaha_brute(hero, BOARD);
        assert!(s < nuts.nut_strength());
        assert!(nuts.is_nuts(s, hero));
    }

    #[test]
    fn removal_changes_nothing_when_hero_blocks_no_nut_pair() {
        let eval = Evaluator::new();
        let nuts = Nuts::new(&build(&eval, &BOARD));
        let hero = [4, 8, 12, 16]; // low clubs
        assert_eq!(nuts.best_avoiding(card_mask(&hero)), nuts.nut_strength());
        let s = eval.omaha_brute(hero, BOARD);
        assert!(!nuts.is_nuts(s, hero));
    }
}
