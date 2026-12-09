use super::*;
use crate::canon::hand_index;
use crate::pairtable::{self, card_mask, hand_pairs, omaha_strength};
use std::sync::OnceLock;

/// Per-node bucket values for every hand (SPEC_D 2.3).
pub struct NodeBuckets { pub strength_pct: Vec<f32>, pub draw: Vec<f32> }   // HANDS entries each

impl NodeBuckets {
    pub fn new() -> NodeBuckets {
        NodeBuckets { strength_pct: vec![0.0; HANDS], draw: vec![0.0; HANDS] }
    }
}

const DEAD: u16 = u16::MAX;
const STRAIGHT_WINDOWS: [u16; 10] = {
    let mut w = [0u16; 10];
    let mut i = 0;
    while i < 9 {
        w[i] = 0b11111 << i;
        i += 1;
    }
    w[9] = 1 << 12 | 0b1111; // ace-low
    w
};

/// The four cards of every hand, indexed by `hand_index`.
pub fn hand_cards() -> &'static [[u8; 4]] {
    static T: OnceLock<Vec<[u8; 4]>> = OnceLock::new();
    T.get_or_init(|| {
        let mut t = vec![[0u8; 4]; HANDS];
        for a in 0..52u8 {
            for b in a + 1..52 {
                for c in b + 1..52 {
                    for d in c + 1..52 {
                        t[hand_index([a, b, c, d])] = [a, b, c, d];
                    }
                }
            }
        }
        t
    })
}

/// Per-board structures; build once per board, reuse across nodes.
pub struct BoardBuckets {
    /// Made-hand strength per hand; `DEAD` when the hand shares a card with the board.
    strength: Vec<u16>,
    draw: Vec<f32>,
}

impl BoardBuckets {
    pub fn new(eval: &crate::eval::Evaluator, board: &[u8]) -> BoardBuckets {
        let table = pairtable::build(eval, board);
        let bmask = card_mask(board);
        let cards = hand_cards();
        let with_draw = board.len() < 5;
        let (pair_masks, board_suits) = if with_draw { (straight_pair_masks(board), suit_counts(board)) } else { ([[0u16; 13]; 13], [0; 4]) };
        let unseen_total = (52 - board.len() - 4) as f32;
        let mut strength = vec![DEAD; HANDS];
        let mut draw = vec![0f32; HANDS];
        for (i, &h) in cards.iter().enumerate() {
            if card_mask(&h) & bmask != 0 {
                continue;
            }
            strength[i] = omaha_strength(&table, &hand_pairs(h));
            if with_draw {
                let unseen = !(bmask | card_mask(&h)) & ((1u64 << 52) - 1);
                let mut rank_mask = 0u16;
                for x in 0..4 {
                    for y in x + 1..4 {
                        let (rx, ry) = ((h[x] >> 2) as usize, (h[y] >> 2) as usize);
                        if rx != ry {
                            rank_mask |= pair_masks[rx.min(ry)][rx.max(ry)];
                        }
                    }
                }
                let mut outs = 0u64;
                for r in 0..13 {
                    if rank_mask >> r & 1 != 0 {
                        outs |= 0b1111u64 << (4 * r);
                    }
                }
                let hs = suit_counts(&h);
                for s in 0..4 {
                    if hs[s] >= 2 && board_suits[s] == 2 {
                        outs |= SUIT_MASK[s];
                    }
                }
                draw[i] = ((outs & unseen).count_ones() as f32 / unseen_total).min(1.0);
            }
        }
        BoardBuckets { strength, draw }
    }

    /// Weighted percentile of each hand inside `reach`; draw values copied through.
    /// Ties sit at their midpoint. Hands that share a board card get 0 for both values.
    pub fn percentiles(&self, reach: &[f32], out: &mut NodeBuckets) {
        let mut hist = vec![0f64; STRENGTHS_LEN];
        for (h, &s) in self.strength.iter().enumerate() {
            if s != DEAD {
                hist[s as usize] += f64::from(reach[h]);
            }
        }
        let total: f64 = hist.iter().sum();
        let mut below = 0.0;
        for v in hist.iter_mut() {
            let w = *v;
            *v = if total > 0.0 { (below + 0.5 * w) / total } else { 0.0 };
            below += w;
        }
        out.strength_pct.resize(HANDS, 0.0);
        out.draw.resize(HANDS, 0.0);
        for (h, &s) in self.strength.iter().enumerate() {
            out.strength_pct[h] = if s == DEAD { 0.0 } else { hist[s as usize] as f32 };
        }
        out.draw.copy_from_slice(&self.draw);
    }
}

const STRENGTHS_LEN: usize = crate::eval::STRENGTHS as usize + 1;
const SUIT_MASK: [u64; 4] = {
    let mut m = [0u64; 4];
    let mut c = 0;
    while c < 52 {
        m[c & 3] |= 1 << c;
        c += 1;
    }
    m
};

fn suit_counts(cards: &[u8]) -> [u8; 4] {
    let mut n = [0u8; 4];
    for &c in cards {
        n[(c & 3) as usize] += 1;
    }
    n
}

/// `m[x][y]` (x < y): ranks r not on the board such that two hole cards of ranks x, y plus r and two board
/// ranks make a straight window that the board does not already give with x, y.
fn straight_pair_masks(board: &[u8]) -> [[u16; 13]; 13] {
    let b = board.iter().fold(0u16, |m, &c| m | 1 << (c >> 2));
    let mut m = [[0u16; 13]; 13];
    for x in 0..13 {
        for y in x + 1..13 {
            for w in STRAIGHT_WINDOWS {
                if w >> x & 1 == 0 || w >> y & 1 == 0 {
                    continue;
                }
                let rest = w & !(1 << x | 1 << y);
                for r in 0..13 {
                    if rest >> r & 1 != 0 && b >> r & 1 == 0 && (rest & !(1 << r)) & !b == 0 {
                        m[x][y] |= 1 << r;
                    }
                }
            }
        }
    }
    m
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::eval::Evaluator;

    #[test]
    fn board_cards_dead_and_percentiles_ordered() {
        let board = [48u8, 37, 18, 9, 4];
        let bb = BoardBuckets::new(&Evaluator::new(), &board);
        let reach: Vec<f32> = vec![1.0; HANDS];
        let mut nb = NodeBuckets::new();
        bb.percentiles(&reach, &mut nb);
        let bmask = card_mask(&board);
        for (h, c) in hand_cards().iter().enumerate() {
            if card_mask(c) & bmask != 0 {
                assert_eq!((nb.strength_pct[h], nb.draw[h]), (0.0, 0.0));
            } else {
                assert!((0.0..=1.0).contains(&nb.strength_pct[h]));
                assert_eq!(nb.draw[h], 0.0, "no draws on the river");
            }
        }
    }

    #[test]
    fn percentile_respects_reach() {
        let board = [48u8, 37, 18];
        let bb = BoardBuckets::new(&Evaluator::new(), &board);
        let mut reach = vec![0f32; HANDS];
        // Two live hands: the stronger gets pct 0.75, the weaker 0.25 (midpoints).
        let (a, b) = (hand_index([47, 46, 45, 44]), hand_index([0, 1, 2, 3]));
        reach[a] = 1.0;
        reach[b] = 1.0;
        let mut nb = NodeBuckets::new();
        bb.percentiles(&reach, &mut nb);
        let (hi, lo) = if nb.strength_pct[a] > nb.strength_pct[b] { (a, b) } else { (b, a) };
        assert!((nb.strength_pct[hi] - 0.75).abs() < 1e-6 && (nb.strength_pct[lo] - 0.25).abs() < 1e-6);
    }

    #[test]
    fn draws_count_flush_and_straight_outs() {
        // cards = rank * 4 + suit. Board 7s 8h Ac.
        let board = [5 * 4, 6 * 4 + 1, 12 * 4 + 2];
        let bb = BoardBuckets::new(&Evaluator::new(), &board);
        let mut nb = NodeBuckets::new();
        bb.percentiles(&vec![1.0; HANDS], &mut nb);
        // 9 T hole cards: a 6 or a J makes the straight, 8 outs of 45 unseen cards.
        let open_ender = hand_index([7 * 4 + 1, 8 * 4 + 1, 0, 1 * 4 + 2]);
        assert!((nb.draw[open_ender] - 8.0 / 45.0).abs() < 1e-6);
        // Two deuces and two kings: no straight window, no flush draw.
        let dry = hand_index([0, 1, 44, 45]);
        assert_eq!(nb.draw[dry], 0.0);
        // Flush draw: two spades in hand, two on the board (7s, 8s): 9 spades left, plus any rank outs.
        let board = [5 * 4 + 3, 6 * 4 + 3, 12 * 4 + 2];
        let bb = BoardBuckets::new(&Evaluator::new(), &board);
        bb.percentiles(&vec![1.0; HANDS], &mut nb);
        let fd = hand_index([0 * 4 + 3, 1 * 4 + 3, 2 * 4, 3 * 4 + 1]);
        assert!(nb.draw[fd] >= 9.0 / 45.0 - 1e-6);
    }
}
