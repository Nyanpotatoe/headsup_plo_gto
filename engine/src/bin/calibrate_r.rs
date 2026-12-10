//! Calibration of the realisation factors R (SPEC_D 4.2).
//!
//! `cargo run --release --bin calibrate_r -- [--flops F] [--turns T] [--rivers K] [--seed S] [--threads N]
//!     [--archetypes nit,tag,...] [--scenarios srp100,...] [--out out/realization.json] [--report file.json]`
//!
//! For each archetype, exploiting seat and pot type, flops are drawn in strata (paired x suitedness)
//! and the best response is solved from the flop with every hero hand present (its range is not
//! cut by earlier choices, so all hand classes get data) against the opponent's modelled range;
//! hero's per-hand EV at the leaf, EV + invested =
//! pot x realised share, is compared with its all-in equity. R of a cell (leaf street, archetype, seat,
//! SPR bucket, suit pattern x equity quintile) is the pot-weighted ratio of realised share to equity.
//!
//! Two phases: phase A solves turns (leaf into the turn: the river is exact) and fits R for the
//! turn leaf; phase B solves flops with that R in the flop-end leaves and fits R for the flop leaf.
//! Preflop passes inside use R = 1 (one iteration, not a fixed point). `--report` compares the
//! preflop decisions under a given file with R = 1.
//!
//! Windows: keeps the machine awake and prints a progress line per unit.
#![allow(dead_code)]
#[path = "harness.rs"]
mod harness;

use harness::{mask, Sim, ARCHETYPES};
use plo4_engine::canon::{enumerate, HANDS};
use plo4_engine::decide::{
    bucket::hand_cards,
    br::{install_preflop, ranking_from_eq, solve_street_from, PreflopData, Sampling},
    realization::Realization,
    tree, Archetype, Seat,
};
use plo4_engine::sweep::sweep_runouts;
use plo4_engine::table::{dequantize, read};
use plo4_engine::{eval::Evaluator, rng::Rng};

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn SetThreadExecutionState(flags: u32) -> u32;
}

fn keep_awake() {
    #[cfg(windows)]
    // SAFETY: plain Win32 call with constant flags (ES_CONTINUOUS | ES_SYSTEM_REQUIRED).
    unsafe {
        SetThreadExecutionState(0x8000_0000 | 0x0000_0001);
    }
}

const SPR_EDGES: [f64; 3] = [3.0, 6.0, 12.0];
const CELLS: usize = 2 * 5 * 2 * 4 * 25;
/// Cells with fewer samples than this fall back to a pooled ratio.
const MIN_SAMPLES: f64 = 3000.0;
const MAX_R: f64 = 5.0;

/// (name, preflop line, stack in bb). SPR at the flop: srp100 13.8, srp60 about 8, 3bp100 about 4, 4bp100 about 1.
const SCENARIOS: [(&str, &[&str], f64); 4] = [
    ("srp100", &["r100", "c"], 100.0),
    ("srp60", &["r100", "c"], 60.0),
    ("3bp100", &["r100", "r100", "c"], 100.0),
    ("4bp100", &["r100", "r100", "r100", "c"], 100.0),
];
/// Flop lines whose end opens a turn: checked through, and a 66% bet called.
const TURN_LINES: [&[&str]; 2] = [&["x", "x"], &["b66", "c"]];

const BINS: usize = 100;

/// Sufficient statistics of one cell: pot-weighted histograms over equity of the weight and of the
/// realised share capped at 1 (the leaf formula caps R x equity at 1), plus the uncapped sums.
#[derive(Clone)]
struct Acc {
    n: f64,
    w: f64,
    sx: f64,
    sy: f64,
    hw: Vec<f64>,
    hy: Vec<f64>,
}

impl Default for Acc {
    fn default() -> Acc {
        Acc { n: 0.0, w: 0.0, sx: 0.0, sy: 0.0, hw: vec![0.0; BINS], hy: vec![0.0; BINS] }
    }
}

impl Acc {
    fn add(&mut self, w: f64, x: f64, y: f64) {
        self.n += 1.0;
        self.w += w;
        self.sx += w * x;
        self.sy += w * y;
        let b = ((x * BINS as f64) as usize).min(BINS - 1);
        self.hw[b] += w;
        self.hy[b] += w * y.min(1.0);
    }
    fn merge(&mut self, o: &Acc) {
        self.n += o.n;
        self.w += o.w;
        self.sx += o.sx;
        self.sy += o.sy;
        self.hw.iter_mut().zip(&o.hw).for_each(|(a, b)| *a += b);
        self.hy.iter_mut().zip(&o.hy).for_each(|(a, b)| *a += b);
    }
    fn minus(&self, o: &Acc) -> Acc {
        let mut r = self.clone();
        r.n -= o.n;
        r.w -= o.w;
        r.sx -= o.sx;
        r.sy -= o.sy;
        r.hw.iter_mut().zip(&o.hw).for_each(|(a, b)| *a -= b);
        r.hy.iter_mut().zip(&o.hy).for_each(|(a, b)| *a -= b);
        r
    }
    /// Weighted mean of min(1, R x equity) and of min(1, share) in this cell.
    fn capped_means(&self, r: f64) -> (f64, f64) {
        let pred: f64 = self.hw.iter().enumerate().map(|(b, w)| w * (r * (b as f64 + 0.5) / BINS as f64).min(1.0)).sum();
        (pred / self.w, self.hy.iter().sum::<f64>() / self.w)
    }
    /// R: the plain ratio of realised share to equity, or with `capped` the R for which the mean of
    /// min(1, R x equity) equals the mean of min(1, share) (the shape of the leaf formula).
    fn solve(&self, capped: bool) -> Option<f64> {
        if self.sx <= 0.0 || self.w <= 0.0 {
            return None;
        }
        if !capped {
            return Some(self.sy / self.sx);
        }
        let (mut lo, mut hi) = (0.0, MAX_R);
        for _ in 0..40 {
            let mid = 0.5 * (lo + hi);
            let (pred, target) = self.capped_means(mid);
            if pred < target { lo = mid } else { hi = mid }
        }
        Some(0.5 * (lo + hi))
    }
}

fn spr_bucket(spr: f64) -> usize {
    SPR_EDGES.iter().filter(|&&e| spr >= e).count()
}

fn cell(leaf: usize, arch: usize, seat: usize, spr: usize, class: usize) -> usize {
    (((leaf * 5 + arch) * 2 + seat) * 4 + spr) * 25 + class
}

fn suit_pattern(cards: [u8; 4]) -> usize {
    let mut n = [0u8; 4];
    cards.iter().for_each(|c| n[(c & 3) as usize] += 1);
    n.sort_unstable_by(|a, b| b.cmp(a));
    match n {
        [1, 1, 1, 1] => 0,
        [2, 1, 1, 0] => 1,
        [2, 2, 0, 0] => 2,
        [3, 1, 0, 0] => 3,
        _ => 4,
    }
}

struct World {
    pattern: Vec<u8>,
    quintile: Vec<u8>,
    edges: [f64; 4],
    eq_by_class: Vec<f64>,
    classes: plo4_engine::canon::Classes,
}

fn load_world() -> World {
    let rows = read(include_bytes!("../../data/static.bin"), include_str!("../../data/static.json")).expect("table");
    let classes = enumerate();
    let eq: Vec<f64> = rows.iter().map(|r| dequantize(r.eq_random_hu)).collect();
    let tiers: Vec<[f64; 6]> = rows.iter().map(|r| r.eq_vs_t.map(dequantize)).collect();
    install_preflop(PreflopData::new(ranking_from_eq(&eq, &classes), &eq, &tiers, &classes));
    // Quintile edges of eq_random_hu over all hands.
    let mut by_hand: Vec<f64> = classes.of_hand.iter().map(|&c| eq[c as usize]).collect();
    by_hand.sort_by(f64::total_cmp);
    let edges = [1, 2, 3, 4].map(|k| by_hand[k * HANDS / 5]);
    let quintile = classes.of_hand.iter().map(|&c| edges.iter().filter(|&&e| eq[c as usize] >= e).count() as u8).collect();
    let mut pattern = vec![0u8; HANDS];
    for (h, cards) in hand_cards().iter().enumerate() {
        pattern[h] = suit_pattern(*cards) as u8;
    }
    World { pattern, quintile, edges, eq_by_class: eq, classes }
}

/// `live[h]` = opponent weight compatible with hero hand `h` (inclusion-exclusion over its cards).
fn live_weights(opp: &[f32]) -> Vec<f64> {
    let cards = hand_cards();
    let (mut s1, mut s2, mut s3) = ([0f64; 52], vec![0f64; 52 * 52], vec![0f64; 52 * 52 * 52]);
    let mut total = 0.0;
    for (o, &r) in opp.iter().enumerate().filter(|(_, &r)| r > 0.0) {
        let (r, c) = (f64::from(r), cards[o]);
        total += r;
        for i in 0..4 {
            s1[c[i] as usize] += r;
            for j in i + 1..4 {
                s2[c[i] as usize * 52 + c[j] as usize] += r;
                for k in j + 1..4 {
                    s3[(c[i] as usize * 52 + c[j] as usize) * 52 + c[k] as usize] += r;
                }
            }
        }
    }
    (0..HANDS)
        .map(|h| {
            let c = cards[h];
            let mut v = total + f64::from(opp[h]);
            for i in 0..4 {
                v -= s1[c[i] as usize];
                for j in i + 1..4 {
                    v += s2[c[i] as usize * 52 + c[j] as usize];
                    for k in j + 1..4 {
                        v -= s3[(c[i] as usize * 52 + c[j] as usize) * 52 + c[k] as usize];
                    }
                }
            }
            v.max(0.0)
        })
        .collect()
}

fn dense(hands: &[u32], reach: &[f32]) -> Vec<f32> {
    let mut v = vec![0f32; HANDS];
    hands.iter().zip(reach).for_each(|(&h, &r)| v[h as usize] = r);
    v
}

/// Hero's EV per hand at the entry node of a street, the hero's reach and the opponent's reach there.
fn hero_entry(sim: &mut Sim, entry: &[String]) -> Result<(Vec<f64>, Vec<f32>, Vec<f32>), String> {
    let r = sim.node(entry)?;
    let hero = sim.cfg.exploiting;
    let mut ev = vec![f64::NAN; HANDS];
    if r.acting == hero {
        let n = r.actions.len();
        for (j, &h) in r.hands.iter().enumerate() {
            ev[h as usize] = (0..n).map(|a| f64::from(r.freqs[j * n + a]) * f64::from(r.evs[j * n + a])).sum();
        }
        return Ok((ev, dense(&r.hands, &r.reach), dense(&r.other_hands, &r.other_reach)));
    }
    // The opponent acts first: hero's value is the sum over the children of EV x opponent weight.
    let (mut cfv, mut live) = (vec![0f64; HANDS], vec![0f64; HANDS]);
    for a in &r.actions {
        let mut p = entry.to_vec();
        p.push(a.clone());
        let c = sim.node(&p)?;
        if c.acting != hero {
            continue;
        }
        let l = live_weights(&dense(&c.other_hands, &c.other_reach));
        let n = c.actions.len();
        for (j, &h) in c.hands.iter().enumerate() {
            let e: f64 = (0..n).map(|k| f64::from(c.freqs[j * n + k]) * f64::from(c.evs[j * n + k])).sum();
            cfv[h as usize] += e * l[h as usize];
            live[h as usize] += l[h as usize];
        }
    }
    for h in 0..HANDS {
        if live[h] > 0.0 {
            ev[h] = cfv[h] / live[h];
        }
    }
    Ok((ev, dense(&r.other_hands, &r.other_reach), dense(&r.hands, &r.reach)))
}

/// Hero's all-in equity per hand against `opp` from the board of `board` to the river.
fn equities(board: &[u8], opp: &[f32], ev: &Evaluator, threads: usize) -> Vec<f64> {
    let deck: Vec<u8> = (0..52u8).filter(|c| !board.contains(c)).collect();
    let runs: Vec<[u8; 2]> = if board.len() == 3 {
        // 256 systematic ordered (turn, river) pairs.
        let all: Vec<[u8; 2]> = deck.iter().flat_map(|&t| deck.iter().filter(move |&&r| r != t).map(move |&r| [t, r])).collect();
        (0..256).map(|i| all[i * all.len() / 256 + all.len() / 512]).collect()
    } else {
        deck.iter().map(|&r| [r, 0]).collect()
    };
    let ones = vec![1f32; HANDS];
    sweep_runouts(ev, board, &runs, &ones, opp, threads).into_iter().map(|(won, tot)| if tot > 0.0 { won / tot } else { f64::NAN }).collect()
}

/// The opponent's reach after its last action on `path` (cached results of the earlier nodes).
fn opp_reach(sim: &Sim, path: &[String]) -> Result<Vec<f32>, String> {
    let opp = sim.cfg.exploiting.other();
    let mut out = vec![1f32; HANDS];
    for i in 0..path.len() {
        let Some(r) = sim.cache.get(&path[..i]) else { continue };
        if r.acting != opp {
            continue;
        }
        let a = r.actions.iter().position(|x| *x == path[i]).ok_or("step not in the cached node")?;
        let n = r.actions.len();
        out = vec![0f32; HANDS];
        r.hands.iter().enumerate().for_each(|(j, &h)| out[h as usize] = r.reach[j] * r.freqs[j * n + a]);
    }
    Ok(out)
}

/// Solves the street of `path` with the whole of hero's range (every hand, whatever it did before)
/// against the opponent's reach from the model; caches the street. False if the opponent has no hands.
fn seed_full(sim: &mut Sim, path: &[String]) -> Result<bool, String> {
    let node = tree::node_at(&sim.spot, path)?;
    let mut opp = opp_reach(sim, path)?;
    mask(&mut opp, &node.board);
    if opp.iter().all(|&x| x <= 0.0) {
        return Ok(false);
    }
    let mut hero = vec![1f32; HANDS];
    mask(&mut hero, &node.board);
    let res = solve_street_from(&sim.spot, path, &sim.model, &sim.real, &sim.cfg, (opp, hero), true, &std::sync::atomic::AtomicBool::new(false), &|_| {})?;
    res.into_iter().for_each(|r| {
        sim.cache.insert(r.path.clone(), std::sync::Arc::new(r));
    });
    Ok(true)
}

fn board_for(stratum: usize, rng: &mut Rng) -> [u8; 3] {
    // Strata: paired x suitedness (rainbow, two-tone, monotone); paired monotone boards do not exist.
    let stratum = [0, 1, 2, 4, 5][stratum % 5];
    loop {
        let b: [u8; 3] = rng.cards();
        let paired = (b[0] >> 2 == b[1] >> 2) || (b[0] >> 2 == b[2] >> 2) || (b[1] >> 2 == b[2] >> 2);
        let suits = b.iter().map(|c| c & 3).collect::<std::collections::BTreeSet<_>>().len();
        if stratum == usize::from(paired) * 3 + (suits - 1).min(2) {
            return b;
        }
    }
}

struct Run<'a> {
    world: &'a World,
    ev: Evaluator,
    acc: Vec<Acc>,
    /// The same hands, only those from odd-numbered flops (the held-out half for the fit error).
    odd: Vec<Acc>,
    parity: usize,
    units: usize,
}

impl Run<'_> {
    /// Adds the hands of a street entry to the cells of `leaf` (0 flop, 1 turn).
    fn collect(&mut self, sim: &mut Sim, entry: &[String], leaf: usize, arch: usize) -> Result<(), String> {
        let node = tree::node_at(&sim.spot, entry)?;
        if node.stacks[0] <= 0.0 || node.stacks[1] <= 0.0 {
            return Ok(());
        }
        let hero = sim.cfg.exploiting;
        let (ev, rho, opp) = hero_entry(sim, entry)?;
        let live = live_weights(&opp);
        let eq = equities(&node.board, &opp, &self.ev, sim.cfg.threads);
        let inv = sim.spot.stack_bb - node.stacks[hero.index()];
        let spr = node.stacks[0].min(node.stacks[1]) / node.pot;
        let b = spr_bucket(spr);
        for h in 0..HANDS {
            let w = f64::from(rho[h]) * live[h];
            if w <= 0.0 || !ev[h].is_finite() || !eq[h].is_finite() {
                continue;
            }
            let share = (ev[h] + inv) / node.pot;
            let class = usize::from(self.world.pattern[h]) * 5 + usize::from(self.world.quintile[h]);
            let c = cell(leaf, arch, hero.index(), b, class);
            self.acc[c].add(w, eq[h], share);
            if self.parity == 1 {
                self.odd[c].add(w, eq[h], share);
            }
        }
        Ok(())
    }
}

/// Fit of every cell with fallbacks: direct, pooled over the quintile, pooled over the pattern too,
/// nearest SPR bucket, 1. Returns (R, counts per fallback level).
fn fit(acc: &[Acc], capped: bool) -> (Vec<f64>, [usize; 5]) {
    let mut r = vec![1.0; CELLS];
    let mut levels = [0usize; 5];
    let pooled = |lo: usize, hi: usize| {
        let mut a = Acc::default();
        acc[lo..hi].iter().for_each(|x| a.merge(x));
        a
    };
    for group in 0..CELLS / 100 {
        for spr in 0..4 {
            let base = group * 100 + spr * 25;
            let all = pooled(base, base + 25);
            for class in 0..25 {
                let a = &acc[base + class];
                let pat = pooled(base + class / 5 * 5, base + class / 5 * 5 + 5);
                let (v, lvl) = if a.n >= MIN_SAMPLES && a.solve(capped).is_some() {
                    (a.solve(capped), 0)
                } else if pat.n >= MIN_SAMPLES && pat.solve(capped).is_some() {
                    (pat.solve(capped), 1)
                } else if all.n >= MIN_SAMPLES && all.solve(capped).is_some() {
                    (all.solve(capped), 2)
                } else {
                    // Nearest SPR bucket of the same group with data.
                    let near = (0..4).filter(|&s| s != spr).filter_map(|s| {
                        let o = pooled(group * 100 + s * 25, group * 100 + s * 25 + 25);
                        (o.n >= MIN_SAMPLES).then(|| ((s as i32 - spr as i32).abs(), o.solve(capped)))
                    });
                    match near.min_by_key(|(d, _)| *d) {
                        Some((_, v)) => (v, 3),
                        None => (None, 4),
                    }
                };
                levels[lvl] += 1;
                r[base + class] = v.unwrap_or(1.0).clamp(0.2, MAX_R);
            }
        }
    }
    (r, levels)
}

/// Held-out error: R fitted on the even flops; in every cell, the odd flops' mean of min(1, R x
/// equity) against their mean realised share (capped at 1 when `capped`). Pot shares, RMS weighted
/// by the odd flops' weight.
fn holdout_error(acc: &[Acc], odd: &[Acc], capped: bool) -> f64 {
    let even: Vec<Acc> = acc.iter().zip(odd).map(|(a, o)| a.minus(o)).collect();
    let (r, _) = fit(&even, capped);
    let (mut se, mut sw) = (0.0, 0.0);
    for (c, o) in odd.iter().enumerate().filter(|(c, o)| o.n >= 500.0 && even[*c].n >= MIN_SAMPLES) {
        let (pred, target) = if capped { o.capped_means(r[c]) } else { (r[c] * o.sx / o.w, o.sy / o.w) };
        se += (pred - target).powi(2) * o.w;
        sw += o.w;
    }
    (se / sw.max(1e-12)).sqrt()
}

fn json(r: &[f64], world: &World, seed: u64, samples: f64, units: usize, rmse: f64, capped: bool, levels: [usize; 5], note: &str) -> String {
    let commit = std::process::Command::new("git").args(["rev-parse", "--short", "HEAD"]).output().ok().and_then(|o| String::from_utf8(o.stdout).ok()).unwrap_or_default();
    let date = std::process::Command::new("git").args(["log", "-1", "--format=%cs"]).output().ok().and_then(|o| String::from_utf8(o.stdout).ok()).unwrap_or_default();
    // Nesting: [leaf][archetype][seat][spr][class].
    let mut s = String::new();
    s.push_str(&format!(
        "{{\"version\":1,\"provenance\":{{\"seed\":{seed},\"samples\":{},\"units\":{units},\"fit_error\":{rmse:.5},\"fit\":\"{}\",\"fit_levels\":[{}],\"git_commit\":\"{}\",\"date\":\"{}\",\"note\":\"{note}\"}},",
        samples as u64,
        if capped { "min(1, R eq) matched to min(1, share)" } else { "ratio of share to eq" },
        levels.map(|l| l.to_string()).join(","),
        commit.trim(),
        date.trim()
    ));
    s.push_str(&format!(
        "\"spr_edges\":[3,6,12],\"classes\":{{\"suit_patterns\":[\"rainbow\",\"single_suited\",\"double_suited\",\"three_suited\",\"monotone\"],\"eq_quintile_edges\":[{}]}},\"r\":",
        world.edges.map(|e| format!("{e:.5}")).join(",")
    ));
    let mut it = r.iter();
    let level = |dims: &[usize], it: &mut std::slice::Iter<f64>| -> String {
        fn rec(dims: &[usize], it: &mut std::slice::Iter<f64>) -> String {
            if dims.is_empty() {
                return format!("{:.4}", it.next().expect("value"));
            }
            format!("[{}]", (0..dims[0]).map(|_| rec(&dims[1..], it)).collect::<Vec<_>>().join(","))
        }
        rec(dims, it)
    };
    s.push_str(&level(&[2, 5, 2, 4, 25], &mut it));
    s.push_str("}\n");
    s
}

fn arg<T: std::str::FromStr>(args: &[String], flag: &str, default: T) -> T {
    args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(default)
}

/// Preflop decisions with the file against R = 1 at hero's first decision (SB: the root; BB: facing
/// the open): fold and raise shares of its range and the share of hands whose pure choice changes.
fn report(world: &World, new_json: &str, threads: usize) {
    println!("preflop decisions with the file against R = 1 (hero's first decision node, all hands weighted by reach)");
    println!("{:8} {:4} {:>9} {:>9} {:>9} {:>9} {:>9}", "opp", "seat", "fold% 1", "fold% new", "raise% 1", "raise% new", "changed%");
    for (name, a) in ARCHETYPES {
        for hero in [Seat::Sb, Seat::Bb] {
            let path: Vec<String> = if hero == Seat::Sb { vec![] } else { vec!["r100".into()] };
            let run = |real: Realization| {
                let mut sim = Sim::new(a, hero, Sampling::plan(plo4_engine::decide::Street::Preflop, 1), threads);
                sim.real = real;
                sim.node(&path).expect("preflop pass")
            };
            let base = run(Realization::identity());
            let mut nr = Realization::load(new_json).expect("realization file");
            nr.set_hand_equities(&world.eq_by_class, &world.classes);
            let cur = run(nr);
            let n = base.actions.len();
            let aggr: Vec<bool> = base.actions.iter().map(|id| !matches!(id.as_str(), "f" | "c" | "x")).collect();
            let argmax = |r: &plo4_engine::decide::br::NodeResult, j: usize| (0..n).max_by(|&x, &y| r.freqs[j * n + x].total_cmp(&r.freqs[j * n + y])).unwrap_or(0);
            let (mut w, mut f0, mut f1, mut a0, mut a1, mut changed) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
            for (j, &h) in base.hands.iter().enumerate() {
                let Ok(k) = cur.hands.binary_search(&h) else { continue };
                let r = f64::from(base.reach[j]);
                w += r;
                f0 += r * f64::from(base.freqs[j * n]);
                f1 += r * f64::from(cur.freqs[k * n]);
                a0 += r * (0..n).filter(|&i| aggr[i]).map(|i| f64::from(base.freqs[j * n + i])).sum::<f64>();
                a1 += r * (0..n).filter(|&i| aggr[i]).map(|i| f64::from(cur.freqs[k * n + i])).sum::<f64>();
                changed += r * f64::from(u8::from(argmax(&base, j) != argmax(&cur, k)));
            }
            let pc = |x: f64| 100.0 * x / w;
            println!("{name:8} {:4} {:9.1} {:9.1} {:9.1} {:9.1} {:9.1}", if hero == Seat::Sb { "SB" } else { "BB" }, pc(f0), pc(f1), pc(a0), pc(a1), pc(changed));
        }
    }
}

fn main() {
    keep_awake();
    let args: Vec<String> = std::env::args().collect();
    let threads: usize = arg(&args, "--threads", 7);
    let world = load_world();
    if let Some(i) = args.iter().position(|a| a == "--report") {
        report(&world, &std::fs::read_to_string(&args[i + 1]).expect("read file"), threads);
        return;
    }
    let flops: usize = arg(&args, "--flops", 12);
    let turns: usize = arg(&args, "--turns", 1);
    let rivers: usize = arg(&args, "--rivers", 8);
    let seed: u64 = arg(&args, "--seed", 1);
    let out: String = arg(&args, "--out", "out/realization.json".to_string());
    let capped = args.iter().any(|a| a == "--capped"); // the leaf formula is uncapped (SPEC_D 4.2)
    let want: Vec<String> = arg(&args, "--archetypes", "nit,tag,lag,station,maniac".to_string()).split(',').map(String::from).collect();
    let want_sc: Vec<String> = arg(&args, "--scenarios", "srp100,srp60,3bp100,4bp100".to_string()).split(',').map(String::from).collect();
    let t0 = std::time::Instant::now();
    let sampling = Sampling { rivers, leaf_rivers_per_turn: 2, reduced_lookahead: true, prune_mass: 0.0, seed };
    let archs: Vec<(usize, Archetype, &str)> = ARCHETYPES.iter().enumerate().filter(|(_, (n, _))| want.iter().any(|w| w == n)).map(|(i, (n, a))| (i, *a, *n)).collect();
    let scenarios: Vec<_> = SCENARIOS.iter().filter(|s| want_sc.iter().any(|w| w == s.0)).collect();
    let mut run = Run { world: &world, ev: Evaluator::new(), acc: vec![Acc::default(); CELLS], odd: vec![Acc::default(); CELLS], parity: 0, units: 0 };
    std::fs::create_dir_all(std::path::Path::new(&out).parent().unwrap_or(std::path::Path::new("."))).ok();
    let total = archs.len() * 2 * scenarios.len() * flops * 2;
    let mut done = 0usize;
    let mut phase_a = String::new();
    let write = |run: &Run, note: &str| {
        let (r, levels) = fit(&run.acc, capped);
        let rmse = holdout_error(&run.acc, &run.odd, capped);
        let samples: f64 = run.acc.iter().map(|a| a.n).sum();
        std::fs::write(&out, json(&r, &world, seed, samples, run.units, rmse, capped, levels, note)).expect("write output");
        println!("[{:.0} s] wrote {out}: {} samples, {} units, held-out cell error {rmse:.4} (pot shares), levels {levels:?}", t0.elapsed().as_secs_f64(), samples, run.units);
    };
    for phase in 0..2 {
        for &(ai, a, name) in &archs {
            for hero in [Seat::Sb, Seat::Bb] {
                for &&(sname, line, stack) in &scenarios {
                    let mut sim = Sim::new(a, hero, sampling.clone(), threads);
                    sim.spot.stack_bb = stack;
                    sim.real = if phase == 1 { Realization::load(&phase_a).expect("load") } else { Realization::identity() };
                    if phase == 1 {
                        sim.real.set_hand_equities(&world.eq_by_class, &world.classes);
                    }
                    if let Err(e) = sim.node(&[]) {
                        println!("preflop pass failed for {name} {sname}: {e}");
                        continue;
                    }
                    let mut rng = Rng(seed * 7919 + (ai * 100 + hero.index() * 10) as u64 + sname.len() as u64);
                    for f in 0..flops {
                        done += 1;
                        run.parity = f % 2;
                        let board = board_for(f, &mut rng);
                        let mut flop: Vec<String> = line.iter().map(|s| s.to_string()).collect();
                        flop.push(tree::board_step(&board));
                        let unit = (|| -> Result<(), String> {
                            sim.cache.retain(|p, _| p.iter().all(|s| !tree::is_board_step(s)));
                            if !seed_full(&mut sim, &flop)? {
                                return Ok(());
                            }
                            if phase == 1 {
                                run.collect(&mut sim, &flop, 0, ai)?;
                            } else {
                                for tl in TURN_LINES {
                                    let mut path = flop.clone();
                                    path.extend(tl.iter().map(|s| s.to_string()));
                                    if tree::node_at(&sim.spot, &path).is_err() {
                                        continue;
                                    }
                                    for _ in 0..turns {
                                        let free: Vec<u8> = (0..52u8).filter(|c| !board.contains(c)).collect();
                                        let t = free[rng.below(free.len())];
                                        let mut p = path.clone();
                                        p.push(tree::board_step(&[t]));
                                        if !seed_full(&mut sim, &p)? {
                                            continue;
                                        }
                                        run.collect(&mut sim, &p, 1, ai)?;
                                    }
                                }
                            }
                            run.units += 1;
                            Ok(())
                        })();
                        if let Err(e) = unit {
                            println!("unit failed ({name} {hero:?} {sname} flop {f}): {e}");
                        }
                        println!("[{:.0} s] phase {} {done}/{total} {name} {hero:?} {sname} flop {f}", t0.elapsed().as_secs_f64(), if phase == 0 { "A" } else { "B" });
                    }
                }
            }
            write(&run, if phase == 0 { "phase A (turn leaf) in progress" } else { "phase B (flop leaf) in progress" });
        }
        if phase == 0 {
            // Phase A is complete: its fit becomes the turn-leaf R of phase B. Flop cells restart empty.
            write(&run, "phase A done");
            phase_a = std::fs::read_to_string(&out).expect("read phase A file");
        }
    }
    write(&run, "complete");
    report(&world, &std::fs::read_to_string(&out).expect("read output"), threads);
    println!("done in {:.0} s", t0.elapsed().as_secs_f64());
}
