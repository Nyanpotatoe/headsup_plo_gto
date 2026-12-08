//! M2: per-board pair table (SPEC 4.1).

use crate::eval::Evaluator;

pub const PAIRS: usize = 1326;
/// Best 5-card strength per hole pair, indexed by `pair_index`; 0 for pairs touching the board.
pub type PairTable = [u16; PAIRS];

#[inline]
pub fn pair_index(a: u8, b: u8) -> usize {
    let (low, high) = (a.min(b) as usize, a.max(b) as usize);
    high * (high - 1) / 2 + low
}

pub fn card_mask(cards: &[u8]) -> u64 {
    cards.iter().fold(0, |m, &c| m | 1 << c)
}

/// Visits every pair clear of the board, in `pair_index` order.
fn each_free_pair(board: &[u8], mut visit: impl FnMut(u8, u8, usize)) {
    let used = card_mask(board);
    let mut index = 0;
    for high in 1..52u8 {
        for low in 0..high {
            if used & (1 << low | 1 << high) == 0 {
                visit(low, high, index);
            }
            index += 1;
        }
    }
}

/// Over every 3-card subset of a board of 3, 4 or 5 cards.
pub fn build(eval: &Evaluator, board: &[u8]) -> PairTable {
    assert!((3..=5).contains(&board.len()), "board needs 3 to 5 cards");
    let mut triples = [[0u8; 3]; 10];
    let mut n = 0;
    for a in 0..board.len() {
        for b in a + 1..board.len() {
            for c in b + 1..board.len() {
                triples[n] = [board[a], board[b], board[c]];
                n += 1;
            }
        }
    }
    let mut table = [0; PAIRS];
    each_free_pair(board, |low, high, index| {
        table[index] = triples[..n].iter().fold(0, |best, &[x, y, z]| best.max(eval.eval5([low, high, x, y, z])));
    });
    table
}

/// River table from the turn table: only the 6 triples containing the river card are new.
pub fn add_river(eval: &Evaluator, turn_table: &PairTable, turn: [u8; 4], river: u8) -> PairTable {
    let mut table = [0; PAIRS];
    each_free_pair(&[turn[0], turn[1], turn[2], turn[3], river], |low, high, index| {
        let mut best = turn_table[index];
        for a in 0..4 {
            for b in a + 1..4 {
                best = best.max(eval.eval5([low, high, turn[a], turn[b], river]));
            }
        }
        table[index] = best;
    });
    table
}

pub fn hand_pairs(h: [u8; 4]) -> [u16; 6] {
    [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)].map(|(i, j)| pair_index(h[i], h[j]) as u16)
}

#[inline]
pub fn omaha_strength(table: &PairTable, pairs: &[u16; 6]) -> u16 {
    pairs.iter().fold(0, |best, &p| best.max(table[p as usize]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;

    #[test]
    fn m2_pair_table_matches_brute_force_on_a_million_hands() {
        let eval = Evaluator::new();
        let mut rng = Rng(1);
        for _ in 0..10_000 {
            let board: [u8; 5] = rng.cards();
            let table = build(&eval, &board);
            let turn = [board[0], board[1], board[2], board[3]];
            assert_eq!(table, add_river(&eval, &build(&eval, &turn), turn, board[4]));
            let free: Vec<u8> = (0..52).filter(|c| !board.contains(c)).collect();
            for _ in 0..100 {
                let mut deck = free.clone();
                let hand: [u8; 4] = std::array::from_fn(|_| deck.swap_remove(rng.below(deck.len())));
                assert_eq!(omaha_strength(&table, &hand_pairs(hand)), eval.omaha_brute(hand, board));
            }
        }
    }
}
