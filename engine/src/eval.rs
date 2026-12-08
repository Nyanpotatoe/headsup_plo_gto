//! M2: 5-card evaluator. Strength is 1..=7462, larger = stronger.

pub const STRENGTHS: u16 = 7462;
const MULTISETS: usize = 6188;

pub struct Evaluator {
    /// Indexed by the 13-bit rank mask of a flush.
    flush: Box<[u16; 8192]>,
    /// Indexed by `multiset_index` of the five ranks.
    other: Box<[u16; MULTISETS]>,
    /// colex[i][r] = C(r + i, i + 1).
    colex: [[u16; 13]; 5],
}

/// Category of a strength: 0 high card, 1 pair, 2 two pair, 3 trips, 4 straight, 5 flush,
/// 6 full house, 7 quads, 8 straight flush.
pub fn category(strength: u16) -> u8 {
    // Cumulative strengths at the top of each category.
    [1277, 4137, 4995, 5853, 5863, 7140, 7296, 7452].iter().take_while(|&&top| strength > top).count() as u8
}

fn sort5(r: &mut [u8; 5]) {
    for (i, j) in [(0, 1), (3, 4), (2, 4), (2, 3), (1, 4), (0, 3), (0, 2), (1, 3), (1, 2)] {
        let (a, b) = (r[i], r[j]);
        r[i] = a.min(b);
        r[j] = a.max(b);
    }
}

/// Sort key of a hand: category, then ranks ordered by (copies, rank). `ranks` is ascending 0..12.
fn describe(ranks: [u8; 5], flush: bool) -> (u8, [u8; 5]) {
    let mut counts = [0u8; 13];
    ranks.iter().for_each(|&r| counts[r as usize] += 1);
    let mut ordered = ranks;
    ordered.sort_unstable_by_key(|&r| std::cmp::Reverse((counts[r as usize], r)));
    let distinct = counts.iter().filter(|&&c| c > 0).count();
    let wheel = ranks == [0, 1, 2, 3, 12];
    let straight = distinct == 5 && (ranks[4] - ranks[0] == 4 || wheel);
    let most = counts[ordered[0] as usize];
    if wheel {
        ordered = [3, 2, 1, 0, 0];
    }
    let category = match (straight, flush, most, distinct) {
        (true, true, ..) => 8,
        (_, _, 4, _) => 7,
        (_, _, 3, 2) => 6,
        (_, true, ..) => 5,
        (true, ..) => 4,
        (_, _, 3, _) => 3,
        (_, _, 2, 3) => 2,
        (_, _, 2, _) => 1,
        _ => 0,
    };
    (category, ordered)
}

impl Evaluator {
    pub fn new() -> Self {
        let mut colex = [[0u16; 13]; 5];
        for (i, row) in colex.iter_mut().enumerate() {
            for (r, value) in row.iter_mut().enumerate() {
                let n = r + i;
                *value = if r == 0 { 0 } else { (0..=i).fold(1u32, |c, k| c * (n - k) as u32 / (k as u32 + 1)) as u16 };
            }
        }
        let mut hands = Vec::with_capacity(STRENGTHS as usize);
        for a in 0..13u8 {
            for b in a..13 {
                for c in b..13 {
                    for d in c..13 {
                        for e in d..13 {
                            let ranks = [a, b, c, d, e];
                            if a == e {
                                continue; // five of a rank
                            }
                            hands.push((describe(ranks, false), ranks, false));
                            if a < b && b < c && c < d && d < e {
                                hands.push((describe(ranks, true), ranks, true));
                            }
                        }
                    }
                }
            }
        }
        hands.sort_unstable();
        let mut evaluator = Evaluator { flush: Box::new([0; 8192]), other: Box::new([0; MULTISETS]), colex };
        for (i, (_, ranks, flush)) in hands.into_iter().enumerate() {
            let strength = i as u16 + 1;
            if flush {
                evaluator.flush[ranks.iter().fold(0, |m, &r| m | 1usize << r)] = strength;
            } else {
                let index = evaluator.multiset_index(ranks);
                evaluator.other[index] = strength;
            }
        }
        evaluator
    }

    #[inline]
    fn multiset_index(&self, sorted: [u8; 5]) -> usize {
        (0..5).map(|i| self.colex[i][sorted[i] as usize] as usize).sum()
    }

    #[inline]
    pub fn eval5(&self, cards: [u8; 5]) -> u16 {
        let [a, b, c, d, e] = cards;
        if ((a ^ b) | (a ^ c) | (a ^ d) | (a ^ e)) & 3 == 0 {
            return self.flush[cards.iter().fold(0, |m, &x| m | 1usize << (x >> 2))];
        }
        let mut ranks = cards.map(|x| x >> 2);
        sort5(&mut ranks);
        self.other[self.multiset_index(ranks)]
    }

    /// Reference Omaha strength: all 60 combinations of 2 hole and 3 board cards.
    pub fn omaha_brute(&self, hand: [u8; 4], board: [u8; 5]) -> u16 {
        let mut best = 0;
        for i in 0..4 {
            for j in i + 1..4 {
                for a in 0..5 {
                    for b in a + 1..5 {
                        for c in b + 1..5 {
                            best = best.max(self.eval5([hand[i], hand[j], board[a], board[b], board[c]]));
                        }
                    }
                }
            }
        }
        best
    }
}

impl Default for Evaluator {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn category_edges_and_one_hand_each() {
        let eval = Evaluator::new();
        let hands: [[u8; 5]; 9] = [
            [0, 20, 41, 28, 12],
            [0, 1, 20, 41, 28],
            [0, 1, 8, 9, 40],
            [0, 1, 2, 20, 41],
            [0, 5, 9, 13, 16],
            [3, 11, 23, 31, 43],
            [0, 1, 2, 4, 5],
            [0, 1, 2, 3, 20],
            [0, 4, 8, 12, 16],
        ];
        for (c, h) in hands.into_iter().enumerate() {
            assert_eq!(category(eval.eval5(h)), c as u8);
        }
        for (s, c) in [(1, 0), (1277, 0), (1278, 1), (5853, 3), (5854, 4), (5863, 4), (5864, 5), (7140, 5), (7141, 6), (7452, 7), (7453, 8), (7462, 8)] {
            assert_eq!(category(s), c, "{s}");
        }
    }

    #[test]
    fn all_five_card_hands_have_the_known_category_frequencies() {
        let eval = Evaluator::new();
        let mut counts = vec![0u32; STRENGTHS as usize + 1];
        for a in 0..52u8 {
            for b in a + 1..52 {
                for c in b + 1..52 {
                    for d in c + 1..52 {
                        for e in d + 1..52 {
                            counts[eval.eval5([e, a, d, b, c]) as usize] += 1;
                        }
                    }
                }
            }
        }
        assert_eq!(counts[0], 0);
        assert!(counts[1..].iter().all(|&c| c > 0));
        // Weakest first: (distinct strengths, hands) per category.
        let bands = [
            (1277, 1_302_540),
            (2860, 1_098_240),
            (858, 123_552),
            (858, 54_912),
            (10, 10_200),
            (1277, 5_108),
            (156, 3_744),
            (156, 624),
            (10, 40),
        ];
        let mut start = 1;
        for (classes, hands) in bands {
            assert_eq!(counts[start..start + classes].iter().sum::<u32>(), hands);
            start += classes;
        }
        assert_eq!(start, STRENGTHS as usize + 1);
    }
}
