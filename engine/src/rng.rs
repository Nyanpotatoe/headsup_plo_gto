/// SplitMix64: seeded and deterministic.
pub struct Rng(pub u64);

impl Rng {
    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    // shortcut: modulo bias is below 1e-17 for n <= 1000; use rejection if n ever gets huge.
    pub fn below(&mut self, n: usize) -> usize {
        (self.next_u64() % n as u64) as usize
    }

    /// `N` distinct cards.
    pub fn cards<const N: usize>(&mut self) -> [u8; N] {
        let mut deck: [u8; 52] = std::array::from_fn(|i| i as u8);
        std::array::from_fn(|i| {
            deck.swap(i, i + self.below(52 - i));
            deck[i]
        })
    }
}

/// Board number `index` of the stream for `seed`: reproducible from the two numbers alone, so work
/// can be split across threads in any order.
pub fn board(seed: u64, index: u64) -> [u8; 5] {
    let mut rng = Rng(seed);
    rng.0 = rng.next_u64() ^ index.wrapping_mul(0xD6E8_FEB8_6659_FD93);
    rng.cards()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boards_are_reproducible_distinct_and_valid() {
        assert_eq!(board(7, 123), board(7, 123));
        assert_ne!(board(7, 123), board(7, 124));
        assert_ne!(board(7, 123), board(8, 123));
        for k in 0..1000 {
            let b = board(1, k);
            assert!(b.iter().all(|&c| c < 52));
            assert!((0..5).all(|i| (i + 1..5).all(|j| b[i] != b[j])));
        }
    }
}
