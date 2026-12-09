//! Timings and peak memory of the layer D best response (SPEC_D 3.6).
//!
//! `cargo run --release --bin bench_br -- <river|turn|flop|pre> [threads] [p2]`
//!
//! One street per process so the peak memory belongs to that street. The opponent is a hash-based
//! surrogate of strength (not correlated with real strength): it measures cost, not exploits.
//! `p2` also runs the opponent-EV pass.
use plo4_engine::canon::{enumerate, hand_index, HANDS};
use plo4_engine::decide::{
    br::{install_preflop, ranking_from_eq, solve_opponent_evs_impl, solve_street_from, BrConfig, PreflopData, Sampling},
    realization::Realization,
    tree, Action, ActionKind, OpponentModel, PolicyCtx, Seat, Street,
};
use plo4_engine::table::{dequantize, read};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

struct SurrogateOpp;

fn surrogate(h: usize) -> f32 {
    let mut z = (h as u64).wrapping_add(0x9E37_79B9_7F4A_7C15).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z ^= z >> 29;
    z = z.wrapping_mul(0x94D0_49BB_1331_11EB);
    ((z >> 40) as f32) / (1u64 << 24) as f32
}

fn policy(to_call: f64, actions: &[Action], reach: &[f32], out: &mut [f32]) {
    let n = actions.len();
    let aggr: Vec<usize> = (0..n).filter(|&i| matches!(actions[i].kind, ActionKind::Bet | ActionKind::Raise | ActionKind::Allin)).collect();
    for h in 0..HANDS {
        if reach[h] <= 0.0 {
            continue;
        }
        let u = surrogate(h);
        let mut p = [0f32; 8];
        if to_call > 0.0 {
            let raise = if aggr.is_empty() { 0.0 } else { ((u - 0.9) / 0.1).clamp(0.0, 1.0) };
            let fold = ((0.4 - u) / 0.2).clamp(0.0, 1.0) * (1.0 - raise);
            p[0] = fold;
            p[1] = 1.0 - fold - raise;
            aggr.iter().for_each(|&i| p[i] = raise / aggr.len() as f32);
        } else {
            let bet = if aggr.is_empty() { 0.0 } else { ((u - 0.5) / 0.3).clamp(0.0, 1.0) };
            p[0] = 1.0 - bet;
            aggr.iter().for_each(|&i| p[i] = bet / aggr.len() as f32);
        }
        for (a, pa) in p.iter().take(n).enumerate() {
            out[a * HANDS + h] = *pa;
        }
    }
}

impl OpponentModel for SurrogateOpp {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        policy(ctx.view.to_call, ctx.view.actions, ctx.reach, out);
    }
    fn profile_hash(&self) -> u64 {
        0
    }
}

#[cfg(windows)]
fn peak_mb() -> f64 {
    #[repr(C)]
    struct Pmc {
        cb: u32,
        faults: u32,
        peak_working_set: usize,
        working_set: usize,
        rest: [usize; 6],
    }
    extern "system" {
        fn K32GetProcessMemoryInfo(h: isize, p: *mut Pmc, cb: u32) -> i32;
        fn GetCurrentProcess() -> isize;
    }
    let mut p = Pmc { cb: std::mem::size_of::<Pmc>() as u32, faults: 0, peak_working_set: 0, working_set: 0, rest: [0; 6] };
    // SAFETY: plain FFI call with a correctly sized, initialised struct.
    unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut p, p.cb) };
    p.peak_working_set as f64 / 1_048_576.0
}

#[cfg(not(windows))]
fn peak_mb() -> f64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| s.lines().find(|l| l.starts_with("VmHWM")).and_then(|l| l.split_whitespace().nth(1)?.parse::<f64>().ok()))
        .map_or(0.0, |kb| kb / 1024.0)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mode = args.get(1).map_or("river", String::as_str);
    let threads: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(7);
    let p2 = args.iter().any(|a| a == "p2");
    // "real": the TAG preset with per-board buckets instead of the hash surrogate.
    let real = args.iter().any(|a| a == "real");
    let tag = plo4_engine::decide::opponent::ProfileModel { profile: plo4_engine::decide::Profile::preset(plo4_engine::decide::Archetype::Tag) };
    let model: &dyn plo4_engine::decide::OpponentModel = if real { &tag } else { &SurrogateOpp };
    let spot = tree::hu_100();
    // Single-raised pot, SB (in position) raised and the BB called.
    let street = match mode {
        "pre" => Street::Preflop,
        "flop" => Street::Flop,
        "turn" => Street::Turn,
        _ => Street::River,
    };
    let steps: &[&str] = match street {
        Street::Preflop => &[],
        Street::Flop => &["r100", "c", "board:Jh7h4d"],
        Street::Turn => &["r100", "c", "board:Jh7h4d", "x", "x", "board:As"],
        Street::River => &["r100", "c", "board:Jh7h4d", "x", "x", "board:As", "x", "x", "board:2c"],
    };
    let path: Vec<String> = steps.iter().map(|s| s.to_string()).collect();
    if street == Street::Preflop {
        let rows = read(include_bytes!("../../data/static.bin"), include_str!("../../data/static.json")).expect("table");
        let classes = enumerate();
        let eq: Vec<f64> = rows.iter().map(|r| dequantize(r.eq_random_hu)).collect();
        let tiers: Vec<[f64; 6]> = rows.iter().map(|r| r.eq_vs_t.map(dequantize)).collect();
        install_preflop(PreflopData::new(ranking_from_eq(&eq, &classes), &eq, &tiers, &classes));
    }
    let node = tree::node_at(&spot, &path).expect("path");
    // Hands that share a card with the board hold no reach.
    let mut full = vec![1f32; HANDS];
    for d in 3..52u8 {
        for c in 2..d {
            for bb in 1..c {
                for a in 0..bb {
                    if [a, bb, c, d].iter().any(|x| node.board.contains(x)) {
                        full[hand_index([a, bb, c, d])] = 0.0;
                    }
                }
            }
        }
    }
    let cfg = BrConfig { exploiting: Seat::Sb, threads, sampling: Sampling::plan(street, 1), want_equity: false, want_opponent_evs: false, archetype: plo4_engine::decide::Archetype::Tag };
    let done = std::sync::atomic::AtomicUsize::new(0);
    let progress = |_f: f32| {
        done.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    };
    let never = AtomicBool::new(false);
    println!("{mode}: threads {threads}, pass 1 ...");
    let runs = if matches!(street, Street::River | Street::Preflop) { 3 } else { 1 };
    let mut results = vec![];
    let mut s1 = 0.0;
    for run in 0..runs {
        let t = Instant::now();
        results = solve_street_from(&spot, &path, model, &Realization::identity(), &cfg, (full.clone(), vec![1f32; HANDS]), real, &never, &progress).expect("pass 1");
        s1 = t.elapsed().as_secs_f64();
        if runs > 1 {
            println!("  run {run}: {s1:.3} s");
        }
    }
    let root = results.iter().find(|r| r.acting == Seat::Sb).expect("a hero node");
    println!("pass 1: {s1:.2} s, {} nodes, root EV {:.4} bb, se_root {:.4}, quality {}, progress calls {}", results.len(), root.summary_ev, root.se_root, root.quality, done.load(std::sync::atomic::Ordering::Relaxed));
    println!("peak working set after pass 1: {:.0} MB", peak_mb());
    if p2 {
        let t = Instant::now();
        let (out, _) = solve_opponent_evs_impl(&spot, &path, model, &Realization::identity(), &cfg, &results, &never, &|_| {}, real).expect("pass 2");
        println!("pass 2: {:.2} s, opponent root EV {:.4}", t.elapsed().as_secs_f64(), out.iter().find(|r| r.acting != Seat::Sb).map_or(f64::NAN, |r| r.summary_ev));
        println!("peak working set after pass 2: {:.0} MB", peak_mb());
    }
}
