//! M1: static rank, connectedness and suit columns (SPEC 3.2-3.4). Ranks here are 2..14.

use crate::canon::Class;

/// Straight windows A2345 .. TJQKA as rank bitmasks; the ace (bit 14) is in both end windows.
pub const WINDOWS: [u16; 10] = {
    let mut windows = [0u16; 10];
    windows[0] = 1 << 14 | 0b1111 << 2;
    let mut low = 2;
    while low <= 10 {
        windows[low - 1] = 0b11111 << low;
        low += 1;
    }
    windows
};

/// Provisional phi(k) for k = 2, 3, 4 (SPEC section 9).
const PHI: [f32; 3] = [1.0, 2.25, 3.375];

#[derive(Debug, PartialEq)]
pub struct Rank {
    pub r: [u8; 4],
    pub rank_pattern: u8,
    pub n_distinct: u8,
    pub dead_cards: u8,
    pub pair_rank_hi: u8,
    pub pair_rank_lo: u8,
    pub pair_improve_outs: u8,
    pub ace_count: u8,
    pub king_count: u8,
    pub n_broadway_cards: u8,
    pub high_norm: f32,
}

#[derive(Debug, PartialEq)]
pub struct Connect {
    pub n2: u8,
    pub n3: u8,
    pub n4: u8,
    pub c2_routes: u8,
    pub maxk: u8,
    pub conn_wtd: f32,
    pub nutwin_top: u8,
}

#[derive(Debug, PartialEq)]
pub struct Suits {
    pub suit_pattern: u8,
    pub fd1_size: u8,
    pub fd1: [u8; 4],
    pub fd2_size: u8,
    pub fd2: [u8; 2],
    pub nut_fd_count: u8,
    pub fd_best_r1: u8,
}

fn rank_of(card: u8) -> u8 {
    (card >> 2) + 2
}

pub fn rank_features(cards: [u8; 4]) -> Rank {
    let mut r = cards.map(rank_of);
    r.sort_unstable_by(|a, b| b.cmp(a));
    let count = |rank: u8| r.iter().filter(|&&x| x == rank).count() as u8;
    // Held ranks with 2+ copies, highest first.
    let paired: Vec<u8> = (2..=14).rev().filter(|&rank| count(rank) >= 2).collect();
    let n_distinct = (2..=14).filter(|&rank| count(rank) > 0).count() as u8;
    let rank_pattern = match (n_distinct, paired.len()) {
        (4, _) => 0,
        (3, _) => 1,
        (2, 2) => 2,
        (2, _) => 3,
        _ => 4,
    };
    Rank {
        r,
        rank_pattern,
        n_distinct,
        dead_cards: 4 - n_distinct,
        pair_rank_hi: paired.first().copied().unwrap_or(0),
        pair_rank_lo: paired.get(1).copied().unwrap_or(0),
        pair_improve_outs: paired.iter().map(|&rank| 4 - count(rank)).sum(),
        ace_count: count(14),
        king_count: count(13),
        n_broadway_cards: r.iter().filter(|&&x| x >= 10).count() as u8,
        high_norm: r.iter().map(|&x| f32::from(x - 2) / 12.0).sum::<f32>() / 4.0,
    }
}

pub fn connect_features(cards: [u8; 4]) -> Connect {
    let set = cards.iter().fold(0u16, |set, &c| set | 1 << rank_of(c));
    let mut n = [0u8; 5];
    let mut maxk = 0;
    let mut nutwin_top = 0;
    for (i, window) in WINDOWS.iter().enumerate() {
        let k = (set & window).count_ones() as u8;
        n[k as usize] += 1;
        maxk = maxk.max(k);
        if k >= 3 {
            nutwin_top = i as u8 + 5; // windows are ordered by top rank, 5..14
        }
    }
    let [_, _, n2, n3, n4] = n;
    Connect {
        n2,
        n3,
        n4,
        c2_routes: n2 + 3 * n3 + 6 * n4,
        maxk,
        conn_wtd: PHI[0] * f32::from(n2) + PHI[1] * f32::from(n3) + PHI[2] * f32::from(n4),
        nutwin_top,
    }
}

pub fn suit_features(cards: [u8; 4]) -> Suits {
    let mut groups: Vec<Vec<u8>> = (0..4)
        .map(|suit| {
            let mut ranks: Vec<u8> = cards.iter().filter(|&&c| c & 3 == suit).map(|&c| rank_of(c)).collect();
            ranks.sort_unstable_by(|a, b| b.cmp(a));
            ranks
        })
        .collect();
    // Size, then ranks from the top: Vec ordering compares top rank, then second.
    groups.sort_by(|a, b| (b.len(), b).cmp(&(a.len(), a)));
    let suit_pattern = match (groups[0].len(), groups[1].len()) {
        (1, _) => 0,
        (2, 1) => 1,
        (2, _) => 2,
        (3, _) => 3,
        _ => 4,
    };
    groups.retain(|g| g.len() >= 2);
    let size = |i: usize| groups.get(i).map_or(0, |g| g.len() as u8);
    let rank = |i: usize, j: usize| groups.get(i).and_then(|g| g.get(j)).copied().unwrap_or(0);
    Suits {
        suit_pattern,
        fd1_size: size(0),
        fd1: std::array::from_fn(|j| rank(0, j)),
        fd2_size: size(1),
        fd2: std::array::from_fn(|j| rank(1, j)),
        nut_fd_count: groups.iter().filter(|g| g[0] == 14).count() as u8,
        fd_best_r1: rank(0, 0).max(rank(1, 0)),
    }
}

/// (name, type, count) in file order. Never change a column's meaning without bumping SCHEMA_VERSION.
pub const COLUMNS: [(&str, &str, usize); 32] = [
    ("class_id", "u16", 1),
    ("canon_cards", "u8", 4),
    ("multiplicity", "u16", 1),
    ("r1_r4", "u8", 4),
    ("rank_pattern", "u8", 1),
    ("n_distinct", "u8", 1),
    ("dead_cards", "u8", 1),
    ("pair_rank_hi", "u8", 1),
    ("pair_rank_lo", "u8", 1),
    ("pair_improve_outs", "u8", 1),
    ("ace_count", "u8", 1),
    ("king_count", "u8", 1),
    ("n_broadway_cards", "u8", 1),
    ("high_norm", "f32", 1),
    ("N2", "u8", 1),
    ("N3", "u8", 1),
    ("N4", "u8", 1),
    ("C2_routes", "u8", 1),
    ("maxk", "u8", 1),
    ("conn_wtd", "f32", 1),
    ("nutwin_top", "u8", 1),
    ("suit_pattern", "u8", 1),
    ("fd1_size", "u8", 1),
    ("fd1_r1_r4", "u8", 4),
    ("fd2_size", "u8", 1),
    ("fd2_r1_r2", "u8", 2),
    ("nut_fd_count", "u8", 1),
    ("fd_best_r1", "u8", 1),
    // Statistical columns (schema 2), all u16 scaled by STAT_SCALE; written by table::assemble.
    ("eq_random_hu", "u16", 1),
    ("eq_vs_T05_T75", "u16", 6),
    ("p_nuts_river", "u16", 1),
    ("p_nuts_by_cat", "u16", 4),
];
pub const SCHEMA_VERSION: u32 = 2;
/// Bytes of the static columns, identical to schema 1.
pub const STATIC_BYTES: usize = 46;
pub const ROW_BYTES: usize = 70;
/// Quantization scale of the statistical columns.
pub const STAT_SCALE: f64 = 65535.0;
/// Columns before this index are static.
pub const FIRST_STAT_COLUMN: usize = 28;

/// Appends the 46 static bytes of one little-endian row (the statistical bytes follow, see table.rs).
pub fn write_row(out: &mut Vec<u8>, class_id: u16, class: &Class) {
    let r = rank_features(class.cards);
    let c = connect_features(class.cards);
    let s = suit_features(class.cards);
    out.extend(class_id.to_le_bytes());
    out.extend(class.cards);
    out.extend(class.multiplicity.to_le_bytes());
    out.extend(r.r);
    out.extend([r.rank_pattern, r.n_distinct, r.dead_cards, r.pair_rank_hi, r.pair_rank_lo]);
    out.extend([r.pair_improve_outs, r.ace_count, r.king_count, r.n_broadway_cards]);
    out.extend(r.high_norm.to_le_bytes());
    out.extend([c.n2, c.n3, c.n4, c.c2_routes, c.maxk]);
    out.extend(c.conn_wtd.to_le_bytes());
    out.extend([c.nutwin_top, s.suit_pattern, s.fd1_size]);
    out.extend(s.fd1);
    out.push(s.fd2_size);
    out.extend(s.fd2);
    out.extend([s.nut_fd_count, s.fd_best_r1]);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Hand from ranks 2..14, one suit per position.
    fn hand(ranks: [u8; 4]) -> [u8; 4] {
        std::array::from_fn(|i| (ranks[i] - 2) * 4 + i as u8)
    }

    #[test]
    fn m1_connectedness_unit_tests() {
        let c = connect_features(hand([6, 7, 8, 9]));
        assert_eq!((c.n2, c.n3, c.n4, c.c2_routes, c.conn_wtd, c.nutwin_top), (2, 2, 2, 20, 13.25, 11));
        let c = connect_features(hand([12, 11, 10, 3]));
        assert_eq!((c.c2_routes, c.nutwin_top), (10, 14));
        let c = connect_features(hand([12, 11, 7, 6]));
        assert_eq!((c.c2_routes, c.nutwin_top), (8, 0));
        assert_eq!(connect_features(hand([12, 11, 6, 5])).c2_routes, 7);
        let paired = connect_features(hand([7, 7, 8, 9]));
        assert_eq!(paired.c2_routes, 11);
        assert_eq!(paired, connect_features(hand([7, 8, 9, 9])));
        assert_eq!(rank_features(hand([7, 7, 8, 9])).dead_cards, 1);
    }

    #[test]
    fn rank_and_suit_columns() {
        let r = rank_features(hand([13, 14, 13, 14]));
        assert_eq!((r.rank_pattern, r.pair_rank_hi, r.pair_rank_lo, r.pair_improve_outs), (2, 14, 13, 4));
        assert_eq!(rank_features(hand([5, 5, 5, 9])).pair_improve_outs, 1);
        assert_eq!(rank_features(hand([5, 5, 5, 5])).rank_pattern, 4);
        // Ac 5c Kd Qd: the ace-high group leads.
        let s = suit_features([48, 12, 45, 41]);
        assert_eq!((s.suit_pattern, s.fd1, s.fd2, s.nut_fd_count, s.fd_best_r1), (2, [14, 5, 0, 0], [13, 12], 1, 14));
        let s = suit_features([48, 44, 40, 36]);
        assert_eq!((s.suit_pattern, s.fd1_size, s.fd1, s.fd2_size), (4, 4, [14, 13, 12, 11], 0));
    }

    #[test]
    fn rows_have_the_declared_width() {
        let declared: usize = COLUMNS.iter().map(|&(_, kind, n)| n * match kind { "u8" => 1, "u16" => 2, _ => 4 }).sum();
        let mut row = Vec::new();
        write_row(&mut row, 0, &Class { cards: [0, 1, 2, 3], multiplicity: 1 });
        assert_eq!((declared, row.len() + 24), (ROW_BYTES, ROW_BYTES));
        assert_eq!(row.len(), STATIC_BYTES);
    }

    /// Flops (card-copy weighted) that make a straight with exactly 2 of the 4 distinct hole ranks.
    fn flop_completions(set: u16) -> u32 {
        let copies = |rank: u32| 4 - u32::from(set >> rank & 1);
        let mut total = 0;
        for a in 2..=14 {
            for b in a + 1..=14 {
                for c in b + 1..=14 {
                    let flop: u16 = 1 << a | 1 << b | 1 << c;
                    if WINDOWS.iter().any(|&w| w & flop == flop && set & w & !flop == w & !flop) {
                        total += copies(a) * copies(b) * copies(c);
                    }
                }
            }
        }
        total
    }

    fn correlation(pairs: &[(f64, f64)]) -> f64 {
        let n = pairs.len() as f64;
        let (mx, my) = pairs.iter().fold((0.0, 0.0), |(x, y), p| (x + p.0 / n, y + p.1 / n));
        let (mut xy, mut xx, mut yy) = (0.0, 0.0, 0.0);
        for p in pairs {
            xy += (p.0 - mx) * (p.1 - my);
            xx += (p.0 - mx).powi(2);
            yy += (p.1 - my).powi(2);
        }
        xy / (xx * yy).sqrt()
    }

    #[test]
    fn m1_distinct_rank_sets() {
        let sets: Vec<[u8; 4]> = (0u16..1 << 13)
            .filter(|m| m.count_ones() == 4)
            .map(|m| {
                let mut ranks = (0..13u8).filter(|r| m >> r & 1 == 1);
                std::array::from_fn(|_| ranks.next().expect("4 bits") + 2)
            })
            .collect();
        assert_eq!(sets.len(), 715);
        // Equal-weight C = C2 + C3 + C4.
        let total = |c: Connect| u32::from(c.n2) + 4 * u32::from(c.n3) + 11 * u32::from(c.n4);
        let all: Vec<_> = sets.iter().map(|&s| (s, total(connect_features(hand(s))))).collect();
        assert_eq!(all.iter().map(|x| x.1).max(), Some(32));
        let mut best: Vec<u8> = all.iter().filter(|x| x.1 == 32).map(|x| x.0[0]).collect();
        best.sort_unstable();
        assert_eq!(best, [4, 5, 6, 7, 8]);

        let mask = |s: [u8; 4]| s.iter().fold(0u16, |m, &r| m | 1 << r);
        assert_eq!(flop_completions(mask([6, 7, 8, 9])), 848);
        assert_eq!(flop_completions(mask([3, 4, 5, 6])), 784);
        let pairs: Vec<_> = sets
            .iter()
            .map(|&s| (f64::from(connect_features(hand(s)).c2_routes), f64::from(flop_completions(mask(s)))))
            .collect();
        let r = correlation(&pairs);
        assert!((r - 0.962).abs() < 0.0005, "{r}");
    }
}
