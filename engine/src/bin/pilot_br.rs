//! Throwaway feasibility pilot for the layer D best response (SPEC_D.md section 3).
//!
//! `cargo run --release --bin pilot_br -- [threads] [river|turn|flop|se|all]`
//!
//! Hero (SB, in position) plays a pure best response against a fixed opponent (BB, first to act
//! postflop) whose policy is a threshold on a hash-based surrogate of hand strength. The surrogate
//! is NOT correlated with real strength: the pilot measures cost and sampling noise, not exploits.
//! Everything is one recursion: tree -> opponent reach vectors -> leaf values (fold by inclusion-
//! exclusion, showdown by `Sweeper::river`, runouts by `sweep_runouts`) -> hero argmax per hand.

use plo4_engine::{
    canon::{hand_index, HANDS},
    eval::Evaluator,
    pairtable::card_mask,
    sweep::{self, Sweeper},
    Tally,
};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::{sync::Mutex, time::Instant};

const OPP: usize = 0; // BB acts first postflop
const HERO: usize = 1;

#[derive(Clone)]
struct Sizing {
    bets: Vec<f64>,
    raises: Vec<f64>,
    max_raises: usize,
}

#[derive(Default)]
struct Counts {
    fold: AtomicUsize,
    show: AtomicUsize,
    runout: AtomicUsize,
    chance: AtomicUsize,
    zero: AtomicUsize,
}

struct Ctx {
    eval: Evaluator,
    cards: Vec<[u8; 4]>,
    u: Vec<f32>,
    ones: Vec<f32>,
    cur: Sizing,
    look: Sizing,
    /// Rivers sampled per turn card (>= 48 means all).
    k: usize,
    /// Streets expanded with betting before leaves become equity leaves (`Runout`).
    max_streets: usize,
    /// Per-turn rivers for equity leaves reached on the flop.
    runout_k: usize,
    prune: f64,
    offset: usize,
    counts: Counts,
}

#[derive(Clone)]
struct St {
    board: Vec<u8>,
    inv: [f64; 2],
    stack: [f64; 2],
    comm: [f64; 2],
    to: usize,
    steps: usize,
    aggr: usize,
    depth: usize,
}

#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Kind {
    Fold,
    Check,
    Call,
    Bet,
    Allin,
}

struct Act {
    kind: Kind,
    amount: f64,
}

fn r2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// Port of `legalActions` in src/solutions/actions.ts (postflop branch).
fn actions(ctx: &Ctx, st: &St) -> Vec<Act> {
    let (me, opp) = (st.to, 1 - st.to);
    let mine = st.comm[me];
    let to_call = (st.comm[opp] - mine).max(0.0);
    let mut v = Vec::new();
    if to_call > 0.0 {
        v.push(Act { kind: Kind::Fold, amount: mine });
        v.push(Act { kind: Kind::Call, amount: r2(mine + to_call.min(st.stack[me])) });
    } else {
        v.push(Act { kind: Kind::Check, amount: mine });
    }
    let stack = st.stack[me];
    if stack <= to_call || st.stack[opp] <= 0.0 {
        return v;
    }
    let sz = if st.depth == 0 { &ctx.cur } else { &ctx.look };
    if to_call > 0.0 && st.aggr as i64 - 1 >= sz.max_raises as i64 {
        return v;
    }
    let pot = st.inv[0] + st.inv[1];
    let is_raise = to_call > 0.0;
    for &f in if is_raise { &sz.raises } else { &sz.bets } {
        let mut amount = r2(mine + to_call + f * (pot + to_call));
        if !is_raise {
            amount = amount.max(1.0);
        }
        let allin = amount - mine >= 0.9 * stack;
        if allin {
            amount = r2(mine + stack);
        }
        if v.iter().any(|a| a.kind >= Kind::Bet && a.amount == amount) {
            continue;
        }
        v.push(Act { kind: if allin { Kind::Allin } else { Kind::Bet }, amount });
    }
    v
}

/// Opponent policy: per action, per hand. A threshold on the surrogate strength `u`.
fn opp_probs(ctx: &Ctx, acts: &[Act]) -> Vec<Vec<f32>> {
    let n = acts.len();
    let facing = acts[0].kind == Kind::Fold;
    let aggr: Vec<usize> = (0..n).filter(|&i| acts[i].kind >= Kind::Bet).collect();
    let mut p = vec![vec![0f32; HANDS]; n];
    for h in 0..HANDS {
        let u = ctx.u[h];
        let raise = !aggr.is_empty() && if facing { u > 0.93 } else { u > 0.75 };
        if raise {
            for &i in &aggr {
                p[i][h] = 1.0 / aggr.len() as f32;
            }
        } else if facing {
            p[if u < 0.4 { 0 } else { 1 }][h] = 1.0;
        } else {
            p[0][h] = 1.0;
        }
    }
    p
}

enum Job {
    Fold { who: usize, inv: [f64; 2], board: Vec<u8> },
    Show { board: [u8; 5], inv: [f64; 2] },
    Runout { board: Vec<u8>, inv: [f64; 2] },
    Chance { st: St },
    Zero,
}

struct JobSpec {
    job: Job,
    reach: Vec<f32>,
}

enum Sub {
    Whole,
    Card(u8, f64),
    Runs(Vec<[u8; 2]>, f64),
}

enum T {
    Leaf(usize),
    Hero(Vec<T>),
    Opp(Vec<T>),
}

fn mass(r: &[f32]) -> f64 {
    r.iter().map(|&x| f64::from(x)).sum()
}

fn collect(ctx: &Ctx, st: &St, reach: &[f32], root_mass: f64, jobs: &mut Vec<JobSpec>) -> T {
    let acts = actions(ctx, st);
    let probs = (st.to == OPP).then(|| opp_probs(ctx, &acts));
    let mut kids = Vec::new();
    for (i, a) in acts.iter().enumerate() {
        let r: Vec<f32> = match &probs {
            Some(p) => reach.iter().zip(&p[i]).map(|(r, p)| r * p).collect(),
            None => reach.to_vec(),
        };
        let mut push = |job: Job, r: Vec<f32>, c: &AtomicUsize| {
            c.fetch_add(1, Relaxed);
            jobs.push(JobSpec { job, reach: r });
            T::Leaf(jobs.len() - 1)
        };
        if ctx.prune > 0.0 && mass(&r) < ctx.prune * root_mass {
            kids.push(push(Job::Zero, Vec::new(), &ctx.counts.zero));
            continue;
        }
        if a.kind == Kind::Fold {
            kids.push(push(Job::Fold { who: st.to, inv: st.inv, board: st.board.clone() }, r, &ctx.counts.fold));
            continue;
        }
        let added = a.amount - st.comm[st.to];
        let mut ns = st.clone();
        ns.inv[st.to] += added;
        ns.stack[st.to] = r2(ns.stack[st.to] - added);
        ns.comm[st.to] = a.amount;
        ns.steps += 1;
        if a.kind >= Kind::Bet {
            ns.aggr += 1;
        }
        if matches!(a.kind, Kind::Check | Kind::Call) && ns.steps >= 2 {
            let b = &ns.board;
            if b.len() == 5 {
                let board = [b[0], b[1], b[2], b[3], b[4]];
                kids.push(push(Job::Show { board, inv: ns.inv }, r, &ctx.counts.show));
            } else if ns.stack[0] <= 0.0 || ns.stack[1] <= 0.0 || ns.depth + 1 >= ctx.max_streets {
                kids.push(push(Job::Runout { board: b.clone(), inv: ns.inv }, r, &ctx.counts.runout));
            } else {
                ns.depth += 1;
                kids.push(push(Job::Chance { st: ns }, r, &ctx.counts.chance));
            }
        } else {
            ns.to = 1 - st.to;
            kids.push(collect(ctx, &ns, &r, root_mass, jobs));
        }
    }
    if st.to == OPP {
        T::Opp(kids)
    } else {
        T::Hero(kids)
    }
}

fn reduce(t: &T, res: &mut [Vec<f64>]) -> Vec<f64> {
    match t {
        T::Leaf(i) => std::mem::take(&mut res[*i]),
        T::Opp(k) => {
            let mut it = k.iter().map(|c| reduce(c, res));
            let mut acc = it.next().expect("kids");
            for v in it {
                acc.iter_mut().zip(&v).for_each(|(a, b)| *a += b);
            }
            acc
        }
        T::Hero(k) => {
            let mut it = k.iter().map(|c| reduce(c, res));
            let mut acc = it.next().expect("kids");
            for v in it {
                acc.iter_mut().zip(&v).for_each(|(a, b)| *a = a.max(*b));
            }
            acc
        }
    }
}

/// Opponent weight compatible with each hero hand (inclusion-exclusion, as in the sweep); 0 for
/// hero hands that touch the board.
fn live_weights(ctx: &Ctx, reach: &[f32], board: &[u8]) -> Vec<f64> {
    let c2: [usize; 52] = std::array::from_fn(|n| n * n.saturating_sub(1) / 2);
    let c3: [usize; 52] = std::array::from_fn(|n| n * n.saturating_sub(1) * n.saturating_sub(2) / 6);
    let (mut total, mut card, mut pair, mut triple) = (0.0, [0.0f64; 52], vec![0.0f64; 1326], vec![0.0f64; 22_100]);
    let slots = |[a, b, c, d]: [u8; 4]| {
        let (a, b, c, d) = (a as usize, b as usize, c as usize, d as usize);
        let p = [c2[b] + a, c2[c] + a, c2[c] + b, c2[d] + a, c2[d] + b, c2[d] + c];
        let t = [a + c2[b] + c3[c], a + c2[b] + c3[d], a + c2[c] + c3[d], b + c2[c] + c3[d]];
        (p, t)
    };
    for (h, &w) in reach.iter().enumerate() {
        if w > 0.0 {
            let w = f64::from(w);
            let cs = ctx.cards[h];
            total += w;
            let (p, t) = slots(cs);
            cs.iter().for_each(|&c| card[c as usize] += w);
            p.iter().for_each(|&s| pair[s] += w);
            t.iter().for_each(|&s| triple[s] += w);
        }
    }
    let mask = card_mask(board);
    (0..HANDS)
        .map(|h| {
            let cs = ctx.cards[h];
            if card_mask(&cs) & mask != 0 {
                return 0.0;
            }
            let (p, t) = slots(cs);
            total - cs.iter().map(|&c| card[c as usize]).sum::<f64>() + p.iter().map(|&s| pair[s]).sum::<f64>()
                - t.iter().map(|&s| triple[s]).sum::<f64>()
                + f64::from(reach[h])
        })
        .collect()
}

fn mask_reach(ctx: &Ctx, reach: &[f32], c: u8) -> Vec<f32> {
    reach.iter().enumerate().map(|(h, &w)| if ctx.cards[h].contains(&c) { 0.0 } else { w }).collect()
}

/// `n` of `total` indices, evenly spaced from a seeded offset.
fn pick(total: usize, n: usize, offset: usize) -> Vec<usize> {
    let n = n.min(total);
    (0..n).map(|j| (offset + j * total / n) % total).collect()
}

/// Cards dealt at a street end and the scale that turns their summed values into an expectation.
fn chance_cards(ctx: &Ctx, st: &St) -> (Vec<u8>, f64) {
    let deck: Vec<u8> = (0..52u8).filter(|c| !st.board.contains(c)).collect();
    if st.board.len() == 3 {
        return (deck, 1.0 / 41.0);
    }
    let idx = pick(deck.len(), ctx.k, ctx.offset);
    (idx.iter().map(|&i| deck[i]).collect(), (48.0 / idx.len() as f64) / 40.0)
}

fn run_card(ctx: &Ctx, st: &St, c: u8, reach: &[f32], sw: &mut Sweeper) -> Vec<f64> {
    let mut s = st.clone();
    s.board.push(c);
    s.comm = [0.0; 2];
    s.to = OPP;
    s.steps = 0;
    s.aggr = 0;
    street_eval(ctx, &s, &mask_reach(ctx, reach, c), 1, Some(sw))
}

/// Sampled runouts of a showdown that skips betting, and the scale to an expectation. On the flop:
/// ordered (turn, river) pairs, `runout_k` rivers per turn; on the turn: `k` rivers.
fn runout_runs(ctx: &Ctx, board: &[u8]) -> (Vec<[u8; 2]>, f64) {
    let deck: Vec<u8> = (0..52u8).filter(|c| !board.contains(c)).collect();
    if board.len() == 4 {
        let idx = pick(deck.len(), ctx.k, ctx.offset);
        return (idx.iter().map(|&i| [deck[i], 0]).collect(), (48.0 / idx.len() as f64) / 40.0);
    }
    let mut runs = Vec::new();
    for (ti, &t) in deck.iter().enumerate() {
        let rivers: Vec<u8> = deck.iter().copied().filter(|&c| c != t).collect();
        for j in pick(rivers.len(), ctx.runout_k, ctx.offset + ti) {
            runs.push([t, rivers[j]]);
        }
    }
    let m = runs.len();
    (runs, (2352.0 / m as f64) / 1640.0)
}

fn runout_value(ctx: &Ctx, board: &[u8], inv: [f64; 2], runs: &[[u8; 2]], scale: f64, reach: &[f32]) -> Vec<f64> {
    let pot = inv[0] + inv[1];
    let sums = sweep::sweep_runouts(&ctx.eval, board, runs, &ctx.ones, reach, 1);
    sums.iter().map(|&(won, w)| scale * (pot * won - inv[HERO] * w)).collect()
}

fn run(ctx: &Ctx, spec: &JobSpec, sw: &mut Sweeper) -> Vec<f64> {
    let mut out = vec![0f64; HANDS];
    match &spec.job {
        Job::Zero => {}
        Job::Fold { who, inv, board } => {
            let live = live_weights(ctx, &spec.reach, board);
            let chips = if *who == OPP { inv[OPP] } else { -inv[HERO] };
            out.iter_mut().zip(&live).for_each(|(o, l)| *o = chips * l);
        }
        Job::Show { board, inv } => {
            let mut t = vec![Tally::default(); HANDS];
            sw.river(&ctx.eval, *board, &ctx.ones, &spec.reach, &mut t);
            let pot = inv[0] + inv[1];
            out.iter_mut().zip(&t).for_each(|(o, t)| *o = pot * (t.below + 0.5 * t.tied) - inv[HERO] * t.total);
        }
        Job::Runout { board, inv } => {
            let (runs, scale) = runout_runs(ctx, board);
            out = runout_value(ctx, board, *inv, &runs, scale, &spec.reach);
        }
        Job::Chance { st } => {
            let (cards, scale) = chance_cards(ctx, st);
            for c in cards {
                let sub = run_card(ctx, st, c, &spec.reach, sw);
                out.iter_mut().zip(&sub).for_each(|(o, v)| *o += scale * v);
            }
        }
    }
    out
}

fn street_eval(ctx: &Ctx, st: &St, reach: &[f32], threads: usize, sw: Option<&mut Sweeper>) -> Vec<f64> {
    let mut jobs = Vec::new();
    let tree = collect(ctx, st, reach, mass(reach), &mut jobs);
    let mut res: Vec<Vec<f64>> = if threads <= 1 {
        let mut own;
        let sw = match sw {
            Some(s) => s,
            None => {
                own = Sweeper::new();
                &mut own
            }
        };
        jobs.iter().map(|j| run(ctx, j, sw)).collect()
    } else {
        // Tasks: one per job, or one per dealt card for chance jobs (finer grain balances threads).
        let mut tasks: Vec<(usize, Sub)> = Vec::new();
        for (i, j) in jobs.iter().enumerate() {
            match &j.job {
                Job::Chance { st } => {
                    let (cards, scale) = chance_cards(ctx, st);
                    tasks.extend(cards.into_iter().map(|c| (i, Sub::Card(c, scale))));
                }
                Job::Runout { board, .. } => {
                    let (runs, scale) = runout_runs(ctx, board);
                    tasks.extend(runs.chunks(12).map(|r| (i, Sub::Runs(r.to_vec(), scale))));
                }
                _ => tasks.push((i, Sub::Whole)),
            }
        }
        let next = AtomicUsize::new(0);
        let out: Mutex<Vec<Vec<f64>>> = Mutex::new(vec![Vec::new(); jobs.len()]);
        std::thread::scope(|s| {
            for _ in 0..threads {
                s.spawn(|| {
                    let mut sw = Sweeper::new();
                    loop {
                        let n = next.fetch_add(1, Relaxed);
                        let Some((i, sub)) = tasks.get(n) else { break };
                        let i = *i;
                        let v = match (sub, &jobs[i].job) {
                            (Sub::Card(c, k), Job::Chance { st }) => {
                                let mut v = run_card(ctx, st, *c, &jobs[i].reach, &mut sw);
                                v.iter_mut().for_each(|x| *x *= k);
                                v
                            }
                            (Sub::Runs(r, k), Job::Runout { board, inv }) => runout_value(ctx, board, *inv, r, *k, &jobs[i].reach),
                            _ => run(ctx, &jobs[i], &mut sw),
                        };
                        let mut out = out.lock().expect("lock");
                        if out[i].is_empty() {
                            out[i] = v;
                        } else {
                            out[i].iter_mut().zip(&v).for_each(|(a, b)| *a += b);
                        }
                    }
                });
            }
        });
        out.into_inner().expect("lock")
    };
    reduce(&tree, &mut res)
}

fn full() -> Sizing {
    Sizing { bets: vec![0.33, 0.66, 1.0], raises: vec![1.0], max_raises: 3 }
}

fn sizing(name: &str) -> Sizing {
    match name {
        "full" => full(),
        "b66r1" => Sizing { bets: vec![0.66, 1.0], raises: vec![1.0], max_raises: 1 },
        "b66" => Sizing { bets: vec![0.66], raises: vec![], max_raises: 0 },
        "b100r1" => Sizing { bets: vec![1.0], raises: vec![1.0], max_raises: 1 },
        _ => Sizing { bets: vec![], raises: vec![], max_raises: 0 }, // check-down
    }
}

fn ctx(cur: &str, look: &str, k: usize, max_streets: usize, runout_k: usize, offset: usize, prune: f64) -> Ctx {
    let mut cards = vec![[0u8; 4]; HANDS];
    for d in 3..52u8 {
        for c in 2..d {
            for b in 1..c {
                for a in 0..b {
                    cards[hand_index([a, b, c, d])] = [a, b, c, d];
                }
            }
        }
    }
    let u = (0..HANDS as u64)
        .map(|i| {
            let mut z = i.wrapping_add(0x9E37_79B9_7F4A_7C15).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z ^= z >> 29;
            z = z.wrapping_mul(0x94D0_49BB_1331_11EB);
            ((z >> 40) as f32) / (1u64 << 24) as f32
        })
        .collect();
    Ctx {
        eval: Evaluator::new(),
        cards,
        u,
        ones: vec![1.0; HANDS],
        cur: sizing(cur),
        look: sizing(look),
        k,
        max_streets,
        runout_k,
        prune,
        offset,
        counts: Counts::default(),
    }
}

/// (pot, per-player stack) of the two spots: single-raised pot and 3-bet pot, 100 bb deep.
const SPOTS: [(&str, f64, f64); 2] = [("SRP", 3.0, 97.0), ("3BP", 10.0, 90.0)];

fn start(board: &[u8], put: f64, stack: f64) -> St {
    St { board: board.to_vec(), inv: [put, put], stack: [stack, stack], comm: [0.0; 2], to: OPP, steps: 0, aggr: 0, depth: 0 }
}

/// (seconds, root EV in bb, per-hand EV in bb) of one best-response pass; the root EV is the average
/// over hero hands off the board of cfv / live opponent weight. Hands with no live opponent: NaN.
fn solve_vec(c: &Ctx, st: &St, threads: usize) -> (f64, f64, Vec<f64>) {
    let mut reach = vec![1f32; HANDS];
    for (h, r) in reach.iter_mut().enumerate() {
        if card_mask(&c.cards[h]) & card_mask(&st.board) != 0 {
            *r = 0.0;
        }
    }
    let t = Instant::now();
    let cfv = street_eval(c, st, &reach, threads, None);
    let secs = t.elapsed().as_secs_f64();
    let live = live_weights(c, &reach, &st.board);
    let ev = cfv.iter().zip(&live).map(|(c, l)| if *l > 0.0 { c / l } else { f64::NAN }).collect();
    (secs, cfv.iter().sum::<f64>() / live.iter().sum::<f64>(), ev)
}

fn solve(c: &Ctx, st: &St, threads: usize) -> (f64, f64) {
    let (s, ev, _) = solve_vec(c, st, threads);
    (s, ev)
}

/// RMS difference of per-hand EVs between two runs, over hands live in both.
fn rms(a: &[f64], b: &[f64]) -> f64 {
    let d: Vec<f64> = a.iter().zip(b).filter(|(x, y)| !x.is_nan() && !y.is_nan()).map(|(x, y)| (x - y).powi(2)).collect();
    (d.iter().sum::<f64>() / d.len() as f64).sqrt()
}

fn counts(c: &Ctx) -> String {
    let g = |a: &AtomicUsize| a.load(Relaxed);
    format!(
        "jobs fold {} show {} runout {} chance {} zero {}",
        g(&c.counts.fold),
        g(&c.counts.show),
        g(&c.counts.runout),
        g(&c.counts.chance),
        g(&c.counts.zero)
    )
}

fn stats(xs: &[f64]) -> (f64, f64) {
    let m = xs.iter().sum::<f64>() / xs.len() as f64;
    let sd = (xs.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (xs.len() - 1).max(1) as f64).sqrt();
    (m, sd)
}

// Cards are rank * 4 + suit.
const FLOP: [u8; 3] = [38, 22, 9]; // Jh 7h 4d
const TURN: u8 = 47; // As
const RIVER: u8 = 0; // 2c

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let threads: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(8);
    let mode = args.get(2).map_or("all", String::as_str);
    let on = |m: &str| mode == m || (mode == "all" && m != "flop47");
    let flop = FLOP.to_vec();
    let turn: Vec<u8> = FLOP.iter().copied().chain([TURN]).collect();
    let river: Vec<u8> = turn.iter().copied().chain([RIVER]).collect();
    println!("threads {threads}; trivial threshold opponent; hero = SB (pure BR), opponent = BB acts first\n");

    if on("cost") {
        let c = ctx("full", "full", 48, 1, 0, 0, 0.0);
        let board = [river[0], river[1], river[2], river[3], river[4]];
        let mut sw = Sweeper::new();
        let mut t = vec![Tally::default(); HANDS];
        let live: Vec<f32> = c.u.iter().map(|&u| if u > 0.8 { 1.0 } else { 0.0 }).collect();
        for (label, reach) in [("uniform", &c.ones), ("20% dense", &live), ("empty", &vec![0f32; HANDS])] {
            sw.river(&c.eval, board, &c.ones, reach, &mut t);
            let start = Instant::now();
            for _ in 0..10 {
                sw.river(&c.eval, board, &c.ones, reach, &mut t);
            }
            println!("river sweep, opponent {label}: {:.1} ms", start.elapsed().as_secs_f64() * 100.0);
        }
        let start = Instant::now();
        for _ in 0..10 {
            std::hint::black_box(live_weights(&c, &c.ones, &river));
        }
        println!("fold leaf (live weights), uniform: {:.1} ms", start.elapsed().as_secs_f64() * 100.0);
        let start = Instant::now();
        for _ in 0..10 {
            std::hint::black_box(live_weights(&c, &live, &river));
        }
        println!("fold leaf (live weights), 20% dense: {:.1} ms", start.elapsed().as_secs_f64() * 100.0);
    }
    if on("check") {
        // Check-down against a uniform opponent is worth exactly 0: a scale error in the chance nodes shows here.
        let (_, put, stack) = SPOTS[0];
        let c = ctx("none", "none", 48, 2, 0, 0, 0.0);
        let (_, ev) = solve(&c, &start(&turn, put, stack), threads);
        println!("turn check-down, all rivers: EV {ev:.6} bb (must be 0)");
        let c = ctx("none", "none", 48, 1, 0, 0, 0.0);
        let (_, ev) = solve(&c, &start(&turn, put, stack), threads);
        println!("turn check-down as equity leaf, all rivers: EV {ev:.6} bb (must be 0)");
    }
    if on("river") {
        for (name, put, stack) in SPOTS {
            let c = ctx("full", "full", 48, 1, 0, 0, 0.0);
            let (s, ev) = solve(&c, &start(&river, put, stack), threads);
            println!("river {name}, full app tree: {s:.3} s, EV {ev:.4} bb, {}", counts(&c));
            let c = ctx("none", "none", 48, 1, 0, 0, 0.0);
            let (_, ev) = solve(&c, &start(&river, put, stack), threads);
            println!("  check-down EV {ev:.4} bb (pot x equity - invested; about 0 for equity 0.5)");
        }
    }
    if on("turn") {
        let (_, put, stack) = SPOTS[0];
        for (look, k, label) in [
            ("full", 4, "river tree: full app tree"),
            ("b66r1", 4, "river tree: bets 66/100, one raise"),
            ("b66", 4, "river tree: bet 66 only, no raise"),
            ("none", 4, "river: check-down (equity leaf)"),
        ] {
            let c = ctx("full", look, k, 2, 0, 0, 0.0);
            let (s, ev) = solve(&c, &start(&turn, put, stack), threads);
            println!("turn SRP K={k} {label}: {s:.2} s, EV {ev:.4} bb, {}", counts(&c));
        }
        for k in [8, 16, 48] {
            let c = ctx("full", "b66", k, 2, 0, 0, 0.0);
            let (s, ev) = solve(&c, &start(&turn, put, stack), threads);
            println!("turn SRP K={k} river tree b66: {s:.2} s, EV {ev:.4} bb");
        }
        let c = ctx("full", "full", 4, 1, 0, 0, 0.0);
        let (s, ev) = solve(&c, &start(&turn, put, stack), threads);
        println!("turn SRP depth-limited at turn end (equity leaf, all rivers K=4): {s:.2} s, EV {ev:.4}");
        let c = ctx("full", "full", 48, 1, 0, 0, 0.0);
        let (s, ev) = solve(&c, &start(&turn, put, stack), threads);
        println!("turn SRP depth-limited at turn end (equity leaf, all 48 rivers): {s:.2} s, EV {ev:.4}");
        let c = ctx("full", "full", 48, 2, 0, 0, 0.002);
        let (s, ev) = solve(&c, &start(&turn, put, stack), threads);
        println!("turn SRP full river tree, all rivers, prune 0.2%: {s:.2} s, EV {ev:.4}, {}", counts(&c));
    }
    if on("flop") {
        let (_, put, stack) = SPOTS[0];
        for k in [2, 4, 8, 16] {
            let c = ctx("full", "full", 48, 1, k, 0, 0.0);
            let (s, ev) = solve(&c, &start(&flop, put, stack), threads);
            println!("flop SRP leaves = equity over all turns x {k} rivers: {s:.2} s, EV {ev:.4} bb, {}", counts(&c));
        }
        let c = ctx("full", "full", 48, 1, 4, 0, 0.005);
        let (s, ev) = solve(&c, &start(&flop, put, stack), threads);
        println!("flop SRP K=4, prune 0.5% of root mass: {s:.2} s, EV {ev:.4} bb, {}", counts(&c));
        let (_, put, stack) = SPOTS[1];
        let c = ctx("full", "full", 48, 1, 4, 0, 0.0);
        let (s, ev) = solve(&c, &start(&flop, put, stack), threads);
        println!("flop 3BP K=4: {s:.2} s, EV {ev:.4} bb, {}", counts(&c));
    }
    if on("flop47") {
        let (_, put, stack) = SPOTS[0];
        let c = ctx("full", "full", 48, 1, 47, 0, 0.0);
        let (s, ev) = solve(&c, &start(&flop, put, stack), threads);
        println!("flop SRP leaves = equity over all turns x 47 rivers: {s:.1} s, EV {ev:.4} bb, {}", counts(&c));
    }
    if on("se") {
        let (_, put, stack) = SPOTS[0];
        println!("
Sampling error against a near-exact reference; 4 seeds per setting");
        println!("(root = |mean EV - reference| and sd of root EV over seeds; hand = RMS error of per-hand EV vs reference)");
        let c = ctx("full", "full", 48, 2, 0, 0, 0.0);
        let (s, rev, rvec) = solve_vec(&c, &start(&turn, put, stack), threads);
        println!("turn reference (full river tree, all 48 rivers): {s:.1} s, EV {rev:.4}");
        for k in [2, 3, 4, 8, 16] {
            let (mut ts, mut evs, mut hs) = (vec![], vec![], vec![]);
            for off in 0..4 {
                let c = ctx("full", "full", k, 2, 0, off * 5 + 1, 0.0);
                let (s, ev, v) = solve_vec(&c, &start(&turn, put, stack), threads);
                ts.push(s);
                evs.push(ev);
                hs.push(rms(&v, &rvec));
            }
            let (m, sd) = stats(&evs);
            println!("turn root, full river tree, K={k}: mean time {:.2} s, EV {m:.4} (ref {rev:.4}), root sd {sd:.4}, per-hand RMS {:.3} bb", stats(&ts).0, stats(&hs).0);
        }
    }
    if on("depth") {
        let (_, put, stack) = SPOTS[0];
        println!("
Error of a shallower lookahead on the turn node, against the full app tree with all 48 rivers");
        let c = ctx("full", "full", 48, 2, 0, 0, 0.0);
        let (s, rev, rvec) = solve_vec(&c, &start(&turn, put, stack), threads);
        println!("reference: {s:.1} s, EV {rev:.4}");
        for (label, look, streets) in [("river tree bets 66/100, one raise", "b66r1", 2), ("river tree bet 66 only", "b66", 2), ("equity leaf at turn end (no river betting)", "full", 1)] {
            let c = ctx("full", look, 48, streets, 0, 0, 0.0);
            let (s, ev, v) = solve_vec(&c, &start(&turn, put, stack), threads);
            println!("{label}, all rivers: {s:.1} s, EV {ev:.4}, per-hand RMS error {:.3} bb", rms(&v, &rvec));
        }
    }
}
