//! Layer A file assembly, quantization and reader (SPEC 3.5 and file format).

use crate::{
    canon::Classes,
    features::{self, COLUMNS, FIRST_STAT_COLUMN, ROW_BYTES, SCHEMA_VERSION, STATIC_BYTES, STAT_SCALE},
    stats::{EquityStats, NutsStats, BATCHES},
};

/// How the run was made; recorded in the manifest. Thread count is deliberately absent: it must not
/// change the output.
pub struct RunInfo {
    pub seed: u64,
    pub git_commit: String,
}

const TIER_NAMES: [&str; 6] = ["eq_vs_T05", "eq_vs_T10", "eq_vs_T20", "eq_vs_T35", "eq_vs_T50", "eq_vs_T75"];

/// Probability to u16: round to nearest of p * 65535 (clamped to 0..=65535).
pub fn quantize(p: f64) -> u16 {
    (p * STAT_SCALE).round().clamp(0.0, STAT_SCALE) as u16
}

pub fn dequantize(q: u16) -> f64 {
    f64::from(q) / STAT_SCALE
}

/// Quantizes the four category probabilities so they sum exactly to `quantize(total)`.
/// Rule (largest remainder): floor every scaled value, then hand the missing units, one each, to
/// the entries with the largest fractional parts (ties: lower index first). If float noise makes
/// the floors overshoot, take units back from the smallest fractional parts that are above zero.
pub fn quantize_categories(by_cat: [f64; 4], total: f64) -> [u16; 4] {
    let scaled = by_cat.map(|p| (p * STAT_SCALE).max(0.0));
    let mut q = scaled.map(|x| x.floor() as i64);
    let mut missing = i64::from(quantize(total)) - q.iter().sum::<i64>();
    let mut order = [0, 1, 2, 3];
    order.sort_by(|&a, &b| (scaled[b] - scaled[b].floor()).total_cmp(&(scaled[a] - scaled[a].floor())));
    while missing > 0 {
        for &i in &order {
            if missing > 0 {
                q[i] += 1;
                missing -= 1;
            }
        }
    }
    for &i in order.iter().rev().cycle().take(64) {
        if missing < 0 && q[i] > 0 {
            q[i] -= 1;
            missing += 1;
        }
    }
    assert_eq!(missing, 0, "categories do not match the total: {by_cat:?} vs {total}");
    q.map(|x| x as u16)
}

pub fn fnv1a64(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, &b| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3))
}

/// (max, 99th percentile by nearest rank, mean) of standard errors.
fn se_summary(se: impl Iterator<Item = f64>) -> (f64, f64, f64) {
    let mut v: Vec<f64> = se.collect();
    v.sort_by(f64::total_cmp);
    let p99 = v[((v.len() as f64 * 0.99).ceil() as usize).max(1) - 1];
    (v[v.len() - 1], p99, v.iter().sum::<f64>() / v.len() as f64)
}

/// Builds the file bytes and the manifest JSON. Pure: same inputs, same output.
pub fn assemble(classes: &Classes, eq: &EquityStats, nuts: &NutsStats, run: &RunInfo) -> (Vec<u8>, String) {
    let n = classes.list.len();
    assert!([eq.eq_random.len(), eq.tiers.len(), eq.se_random.len(), eq.se_tiers.len()].iter().all(|&l| l == n));
    assert!([nuts.p_nuts.len(), nuts.by_cat.len(), nuts.se.len()].iter().all(|&l| l == n));

    let mut data = Vec::with_capacity(n * ROW_BYTES);
    for (id, class) in classes.list.iter().enumerate() {
        features::write_row(&mut data, id as u16, class);
        let mut stat = vec![quantize(eq.eq_random[id])];
        stat.extend(eq.tiers[id].map(quantize));
        stat.push(quantize(nuts.p_nuts[id]));
        stat.extend(quantize_categories(nuts.by_cat[id], nuts.p_nuts[id]));
        data.extend(stat.iter().flat_map(|q| q.to_le_bytes()));
    }
    assert_eq!(data.len(), n * ROW_BYTES);

    let columns: Vec<String> = COLUMNS
        .iter()
        .enumerate()
        .map(|(i, (name, kind, count))| {
            let scale = if i >= FIRST_STAT_COLUMN { STAT_SCALE } else { 1.0 };
            format!("    {{\"name\": \"{name}\", \"type\": \"{kind}\", \"count\": {count}, \"scale\": {scale}}}")
        })
        .collect();
    let mut accuracy = vec![("eq_random_hu".to_string(), se_summary(eq.se_random.iter().copied()))];
    for (t, name) in TIER_NAMES.iter().enumerate() {
        accuracy.push((name.to_string(), se_summary(eq.se_tiers.iter().map(|s| s[t]))));
    }
    accuracy.push(("p_nuts_river".to_string(), se_summary(nuts.se.iter().copied())));
    let accuracy: Vec<String> = accuracy
        .iter()
        .map(|(name, (max, p99, mean))| {
            format!("    \"{name}\": {{\"se_max\": {max}, \"se_p99\": {p99}, \"se_mean\": {mean}}}")
        })
        .collect();
    let manifest = format!(
        "{{\n  \"schema_version\": {},\n  \"byte_order\": \"little\",\n  \"rows\": {},\n  \"row_bytes\": {},\n  \"static_bytes\": {},\n  \"seed\": {},\n  \"git_commit\": \"{}\",\n  \"sample_counts\": {{\"equity_boards\": {}, \"nuts_boards\": {}, \"batches\": {}}},\n  \"checksum_fnv1a64\": \"{:016x}\",\n  \"columns\": [\n{}\n  ],\n  \"accuracy\": {{\n{}\n  }}\n}}\n",
        SCHEMA_VERSION,
        n,
        ROW_BYTES,
        STATIC_BYTES,
        run.seed,
        run.git_commit,
        eq.boards,
        nuts.boards,
        BATCHES,
        fnv1a64(&data),
        columns.join(",\n"),
        accuracy.join(",\n"),
    );
    (data, manifest)
}

/// One parsed row. `statics` is the raw 46-byte static part (SPEC 3.1-3.4).
#[derive(Debug, PartialEq)]
pub struct Row {
    pub class_id: u16,
    pub canon_cards: [u8; 4],
    pub multiplicity: u16,
    pub statics: [u8; STATIC_BYTES],
    pub eq_random_hu: u16,
    pub eq_vs_t: [u16; 6],
    pub p_nuts_river: u16,
    pub p_nuts_by_cat: [u16; 4],
}

/// Top-level scalar `"key": value` of the manifest, as text (strings keep their quotes).
fn manifest_field<'a>(manifest: &'a str, key: &str) -> Option<&'a str> {
    let rest = &manifest[manifest.find(&format!("\"{key}\":"))? + key.len() + 3..];
    Some(rest[..rest.find([',', '\n', '}'])?].trim())
}

fn field_u64(manifest: &str, key: &str) -> Result<u64, String> {
    manifest_field(manifest, key).and_then(|v| v.parse().ok()).ok_or(format!("manifest field {key} missing"))
}

/// Parses `static.bin` and checks it against `static.json`: schema version, row count, row width,
/// length and checksum.
pub fn read(data: &[u8], manifest: &str) -> Result<Vec<Row>, String> {
    let (version, rows, width) = (
        field_u64(manifest, "schema_version")?,
        field_u64(manifest, "rows")? as usize,
        field_u64(manifest, "row_bytes")? as usize,
    );
    if version != u64::from(SCHEMA_VERSION) || width != ROW_BYTES {
        return Err(format!("schema {version} / row width {width} not supported"));
    }
    if data.len() != rows * width {
        return Err(format!("{} bytes, manifest says {rows} rows x {width}", data.len()));
    }
    let want = manifest_field(manifest, "checksum_fnv1a64").map(|v| v.trim_matches('"'));
    let got = format!("{:016x}", fnv1a64(data));
    if want != Some(got.as_str()) {
        return Err(format!("checksum {got} does not match manifest {want:?}"));
    }
    Ok(data.chunks(width).map(parse_row).collect())
}

fn parse_row(row: &[u8]) -> Row {
    let u16_at = |i: usize| u16::from_le_bytes([row[i], row[i + 1]]);
    let s = STATIC_BYTES;
    Row {
        class_id: u16_at(0),
        canon_cards: row[2..6].try_into().expect("4 bytes"),
        multiplicity: u16_at(6),
        statics: row[..s].try_into().expect("46 bytes"),
        eq_random_hu: u16_at(s),
        eq_vs_t: std::array::from_fn(|t| u16_at(s + 2 + 2 * t)),
        p_nuts_river: u16_at(s + 14),
        p_nuts_by_cat: std::array::from_fn(|c| u16_at(s + 16 + 2 * c)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::canon;

    /// Deterministic fake statistics: an LCG of the class id.
    fn unit(id: usize, salt: u64) -> f64 {
        let x = (id as u64 + 1).wrapping_mul(6364136223846793005).wrapping_add(salt.wrapping_mul(1442695040888963407));
        (x >> 11) as f64 / (1u64 << 53) as f64
    }

    fn synthetic(n: usize) -> (EquityStats, NutsStats) {
        let eq = EquityStats {
            boards: 1000,
            eq_random: (0..n).map(|i| unit(i, 1)).collect(),
            tiers: (0..n).map(|i| std::array::from_fn(|t| unit(i, 2 + t as u64))).collect(),
            se_random: (0..n).map(|i| 0.001 * unit(i, 9)).collect(),
            se_tiers: (0..n).map(|i| std::array::from_fn(|t| 0.001 * unit(i, 10 + t as u64))).collect(),
        };
        let nuts = NutsStats {
            boards: 500,
            p_nuts: (0..n).map(|i| unit(i, 20)).collect(),
            by_cat: (0..n)
                .map(|i| {
                    let w: [f64; 4] = std::array::from_fn(|c| unit(i, 21 + c as u64));
                    let p = unit(i, 20);
                    w.map(|x| x / w.iter().sum::<f64>() * p)
                })
                .collect(),
            se: (0..n).map(|i| 0.003 * unit(i, 30)).collect(),
        };
        (eq, nuts)
    }

    fn build() -> (Classes, Vec<u8>, String) {
        let classes = canon::enumerate();
        let (eq, nuts) = synthetic(classes.list.len());
        let run = RunInfo { seed: 42, git_commit: "abc123".into() };
        let (data, manifest) = assemble(&classes, &eq, &nuts, &run);
        (classes, data, manifest)
    }

    #[test]
    fn quantization_rounds_to_nearest_and_inverts() {
        assert_eq!((quantize(0.0), quantize(1.0), quantize(0.5)), (0, 65535, 32768));
        assert_eq!(quantize(1.5), 65535);
        assert_eq!(quantize(-0.1), 0);
        for q in [0u16, 1, 777, 65534, 65535] {
            assert_eq!(quantize(dequantize(q)), q);
        }
        for i in 0..1000 {
            let p = unit(i, 5);
            assert!((dequantize(quantize(p)) - p).abs() <= 0.5 / STAT_SCALE + 1e-12);
        }
    }

    #[test]
    fn categories_sum_to_the_total_after_rounding() {
        // 4 x 2.4 units, total 9.6 -> 10: the two extra units go to the first two (equal fractions).
        let u = 1.0 / STAT_SCALE;
        assert_eq!(quantize_categories([2.4 * u; 4], 9.6 * u), [3, 3, 2, 2]);
        // Largest fraction wins regardless of position.
        assert_eq!(quantize_categories([0.1 * u, 0.2 * u, 0.9 * u, 0.8 * u], 2.0 * u), [0, 0, 1, 1]);
        assert_eq!(quantize_categories([0.0; 4], 0.0), [0; 4]);
        // Float noise: the parts overshoot the total by a hair.
        assert_eq!(quantize_categories([1.0 * u + 1e-12, 2.0 * u, 0.0, 0.0], 3.0 * u).iter().sum::<u16>(), 3);
    }

    #[test]
    fn round_trip_through_the_reader() {
        let (classes, data, manifest) = build();
        let (eq, nuts) = synthetic(classes.list.len());
        let rows = read(&data, &manifest).expect("valid");
        assert_eq!(rows.len(), classes.list.len());
        let half = 0.5 / STAT_SCALE + 1e-12;
        for (id, row) in rows.iter().enumerate() {
            assert_eq!((row.class_id as usize, row.canon_cards, row.multiplicity), (id, classes.list[id].cards, classes.list[id].multiplicity));
            assert!((dequantize(row.eq_random_hu) - eq.eq_random[id]).abs() <= half);
            assert!((dequantize(row.p_nuts_river) - nuts.p_nuts[id]).abs() <= half);
            for t in 0..6 {
                assert!((dequantize(row.eq_vs_t[t]) - eq.tiers[id][t]).abs() <= half);
            }
            // Largest-remainder moves a part by less than one unit.
            for c in 0..4 {
                assert!((dequantize(row.p_nuts_by_cat[c]) - nuts.by_cat[id][c]).abs() < 1.0 / STAT_SCALE + 1e-12);
            }
            assert_eq!(row.p_nuts_by_cat.iter().map(|&x| u32::from(x)).sum::<u32>(), u32::from(row.p_nuts_river));
        }
    }

    #[test]
    fn static_bytes_are_identical_to_schema_1() {
        let (classes, data, _) = build();
        let mut v1 = Vec::new();
        let mut static_part = Vec::new();
        for (id, class) in classes.list.iter().enumerate() {
            features::write_row(&mut v1, id as u16, class);
            static_part.extend(&data[id * ROW_BYTES..id * ROW_BYTES + STATIC_BYTES]);
        }
        assert_eq!(static_part, v1);
        // Checksum of the schema 1 file (build_table at commit 8b96d9b).
        assert_eq!(format!("{:016x}", fnv1a64(&static_part)), "c4e4447208e4b113");
    }

    #[test]
    fn manifest_has_every_field() {
        let (_, _, m) = build();
        for key in ["schema_version\": 2", "byte_order", "rows\": 16432", "row_bytes\": 70", "seed\": 42", "git_commit\": \"abc123\"", "equity_boards\": 1000", "nuts_boards\": 500", "batches\": 20", "checksum_fnv1a64", "columns", "accuracy"] {
            assert!(m.contains(&format!("\"{key}")), "missing {key}");
        }
        for name in ["eq_random_hu", "eq_vs_T05", "eq_vs_T75", "p_nuts_river"] {
            assert!(m.contains(&format!("\"{name}\": {{\"se_max\"")), "no accuracy for {name}");
        }
        assert_eq!(m.matches("\"se_p99\"").count(), 8);
    }

    #[test]
    fn se_summary_orders_max_p99_mean() {
        let (max, p99, mean) = se_summary((1..=100).map(f64::from));
        assert_eq!((max, p99, mean), (100.0, 99.0, 50.5));
    }

    #[test]
    fn corruption_and_truncation_are_rejected() {
        let (_, mut data, manifest) = build();
        data[12345] ^= 1;
        assert!(read(&data, &manifest).unwrap_err().contains("checksum"));
        data[12345] ^= 1;
        assert!(read(&data[..data.len() - 1], &manifest).is_err());
        assert!(read(&data, &manifest.replace("\"rows\": 16432", "\"rows\": 16431")).is_err());
    }

    #[test]
    fn assembly_is_deterministic() {
        let (_, a, ma) = build();
        let (_, b, mb) = build();
        assert!(a == b && ma == mb);
    }
}
