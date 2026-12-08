//! Checks a built table and prints values to eyeball: `cargo run --release --bin validate_table [dir]`.

use plo4_engine::{
    canon::{self, hand_index},
    table::{self, dequantize},
};
use std::{fs, path::PathBuf};

fn name(cards: [u8; 4]) -> String {
    // Canonical suits have no real names; a b c d mark which cards share a suit.
    cards.iter().rev().map(|&c| format!("{}{}", b"23456789TJQKA"[(c >> 2) as usize] as char, b"abcd"[(c & 3) as usize] as char)).collect()
}

/// Card code from rank 2..=14 and suit 0..=3.
fn card(rank: u8, suit: u8) -> u8 {
    (rank - 2) * 4 + suit
}

fn main() {
    let dir = PathBuf::from(std::env::args().nth(1).unwrap_or_else(|| "out/full".into()));
    let data = fs::read(dir.join("static.bin")).expect("static.bin");
    let manifest = fs::read_to_string(dir.join("static.json")).expect("static.json");
    let rows = table::read(&data, &manifest).expect("table must validate against its manifest");
    println!("read {} rows: checksum, row width and row count match the manifest", rows.len());

    let hands: u64 = rows.iter().map(|r| u64::from(r.multiplicity)).sum();
    assert_eq!(hands, canon::HANDS as u64);
    let bad = rows.iter().filter(|r| r.p_nuts_by_cat.iter().map(|&q| u32::from(q)).sum::<u32>() != u32::from(r.p_nuts_river)).count();
    assert_eq!(bad, 0, "category split must sum to p_nuts_river");
    println!("multiplicities sum to {hands}; p_nuts_by_cat sums to p_nuts_river in every row");

    let mean = |f: &dyn Fn(&table::Row) -> u16| {
        rows.iter().map(|r| f64::from(r.multiplicity) * dequantize(f(r))).sum::<f64>() / hands as f64
    };
    println!("\nweighted means (by hands):");
    println!("  eq_random_hu {:.5} (symmetry says 0.5)", mean(&|r| r.eq_random_hu));
    for (t, label) in ["T05", "T10", "T20", "T35", "T50", "T75"].iter().enumerate() {
        println!("  eq_vs_{label} {:.5}", mean(&|r| r.eq_vs_t[t]));
    }
    println!("  p_nuts_river {:.5}", mean(&|r| r.p_nuts_river));
    for (c, label) in ["straight", "flush", "full house+", "trips or lower"].iter().enumerate() {
        println!("    {label}: {:.5}", mean(&|r| r.p_nuts_by_cat[c]));
    }

    let mut by_eq: Vec<&table::Row> = rows.iter().collect();
    by_eq.sort_by_key(|r| std::cmp::Reverse(r.eq_random_hu));
    let show = |r: &table::Row| {
        format!("{}  eq {:.2}%  vs T05 {:.2}%  p_nuts {:.2}%", name(r.canon_cards), dequantize(r.eq_random_hu) * 100.0, dequantize(r.eq_vs_t[0]) * 100.0, dequantize(r.p_nuts_river) * 100.0)
    };
    println!("\nhighest eq_random_hu:");
    by_eq.iter().take(10).for_each(|r| println!("  {}", show(r)));
    println!("lowest eq_random_hu:");
    by_eq.iter().rev().take(10).for_each(|r| println!("  {}", show(r)));

    let classes = canon::enumerate();
    println!("\nselected hands:");
    for (label, hand) in [
        ("AAKK double-suited", [card(14, 0), card(13, 0), card(14, 1), card(13, 1)]),
        ("9876 double-suited", [card(9, 0), card(8, 0), card(7, 1), card(6, 1)]),
        ("8632 rainbow", [card(8, 0), card(6, 1), card(3, 2), card(2, 3)]),
        ("AAAA", [card(14, 0), card(14, 1), card(14, 2), card(14, 3)]),
    ] {
        let row = &rows[classes.of_hand[hand_index(hand)] as usize];
        println!("  {label}: {}", show(row));
    }
}
