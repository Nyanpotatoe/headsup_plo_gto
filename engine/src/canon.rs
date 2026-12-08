//! M0: suit-isomorphism classes of PLO4 starting hands (SPEC section 3).

pub const HANDS: usize = 270_725;
pub const CLASSES: usize = 16_432;

fn suit_permutations() -> Vec<[u8; 4]> {
    let mut out = Vec::with_capacity(24);
    for a in 0..4u8 {
        for b in 0..4 {
            for c in 0..4 {
                for d in 0..4 {
                    if (1 << a | 1 << b | 1 << c | 1 << d) == 0b1111 {
                        out.push([a, b, c, d]);
                    }
                }
            }
        }
    }
    out
}

/// Smallest sorted card tuple over all 24 suit permutations. Card order equals (rank, suit) order.
fn canonical(hand: [u8; 4], permutations: &[[u8; 4]]) -> [u8; 4] {
    permutations
        .iter()
        .map(|p| {
            let mut mapped = hand.map(|c| (c & !3) | p[(c & 3) as usize]);
            mapped.sort_unstable();
            mapped
        })
        .min()
        .expect("24 permutations")
}

fn choose(n: usize, k: usize) -> usize {
    if n < k {
        return 0;
    }
    (0..k).fold(1, |result, i| result * (n - i) / (i + 1))
}

/// Colexicographic index of a hand of 4 distinct cards, in any order.
pub fn hand_index(mut hand: [u8; 4]) -> usize {
    hand.sort_unstable();
    (0..4).map(|i| choose(hand[i] as usize, i + 1)).sum()
}

pub struct Class {
    pub cards: [u8; 4],
    pub multiplicity: u16,
}

pub struct Classes {
    /// Indexed by class_id: sorted by canonical tuple.
    pub list: Vec<Class>,
    /// class_id of every hand, indexed by `hand_index`.
    pub of_hand: Vec<u16>,
}

pub fn enumerate() -> Classes {
    let permutations = suit_permutations();
    let mut keys = Vec::with_capacity(HANDS);
    for a in 0..52u8 {
        for b in a + 1..52 {
            for c in b + 1..52 {
                for d in c + 1..52 {
                    let hand = [a, b, c, d];
                    keys.push((canonical(hand, &permutations), hand_index(hand)));
                }
            }
        }
    }
    keys.sort_unstable();
    let mut list: Vec<Class> = Vec::with_capacity(CLASSES);
    let mut of_hand = vec![0u16; HANDS];
    for (cards, index) in keys {
        if list.last().map_or(true, |class| class.cards != cards) {
            list.push(Class { cards, multiplicity: 0 });
        }
        list.last_mut().expect("just pushed").multiplicity += 1;
        of_hand[index] = (list.len() - 1) as u16;
    }
    Classes { list, of_hand }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn m0_class_counts() {
        let classes = enumerate();
        assert_eq!(classes.list.len(), CLASSES);
        assert_eq!(classes.list.iter().map(|c| c.multiplicity as usize).sum::<usize>(), HANDS);
        let mut patterns = BTreeMap::new();
        for class in &classes.list {
            let mut counts = [0u8; 4];
            class.cards.iter().for_each(|c| counts[(c & 3) as usize] += 1);
            counts.sort_unstable_by(|a, b| b.cmp(a));
            *patterns.entry(counts).or_insert(0) += 1;
        }
        let expected = [
            ([1, 1, 1, 1], 1820),
            ([2, 1, 1, 0], 7098),
            ([2, 2, 0, 0], 3081),
            ([3, 1, 0, 0], 3718),
            ([4, 0, 0, 0], 715),
        ];
        assert_eq!(patterns, BTreeMap::from(expected));
    }

    #[test]
    fn suit_swaps_share_a_class() {
        let classes = enumerate();
        assert_eq!(classes.of_hand[hand_index([48, 49, 44, 45])], classes.of_hand[hand_index([47, 46, 51, 50])]);
    }
}
