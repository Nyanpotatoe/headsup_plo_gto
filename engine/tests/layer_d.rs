//! Fast versions of the SPEC_D 6 acceptance tests: known leaks, best response against fixed
//! alternatives, simulation against computation. Everything runs on exact river passes (about 0.2 s
//! each) from 8 seeded river spots of a single-raised pot; the turn-level checks are in the
//! `harness` binary (`--check`), because an exact turn pass takes about 17 s.
#[path = "../src/bin/harness.rs"]
mod harness;

use harness::{mean_se, Sim, ARCHETYPES};
use plo4_engine::canon::HANDS;
use plo4_engine::decide::{
    bucket::hand_cards,
    br::{evaluate_fixed, solve_street_from, BrConfig, NodeResult, Sampling},
    opponent::ProfileModel,
    realization::{mini_json, Realization},
    tree, ActionKind, Archetype, HeroPolicy, OpponentModel, PolicyCtx, Profile, Seat, Street,
};
use plo4_engine::eval::Evaluator;
use plo4_engine::rng::Rng;
use std::sync::atomic::AtomicBool;
use std::sync::OnceLock;

struct RiverSpot {
    /// Path to the river's first node (the big blind to act).
    path: Vec<String>,
    board: Vec<u8>,
    /// The mock heuristic strategy for the big blind there, `HANDS * actions` entries, hand-major.
    mock: Vec<f32>,
    n_actions: usize,
}

fn spots() -> &'static Vec<RiverSpot> {
    static S: OnceLock<Vec<RiverSpot>> = OnceLock::new();
    S.get_or_init(|| {
        let bytes: &[u8] = include_bytes!("../data/mock_river_spots.bin");
        let len = u32::from_le_bytes(bytes[..4].try_into().expect("header length")) as usize;
        let head = mini_json::parse(std::str::from_utf8(&bytes[4..4 + len]).expect("utf8")).expect("header");
        let mut at = 4 + len;
        let spot = tree::hu_100();
        head.get("spots")
            .arr()
            .iter()
            .map(|s| {
                let path: Vec<String> = s.get("path").arr().iter().map(|p| p.str().to_string()).collect();
                let n = s.get("actions").arr().len();
                let live = s.get("hands").num() as usize;
                let board = tree::node_at(&spot, &path).expect("path").board;
                let mut mock = vec![0f32; HANDS * n];
                let mut used = 0;
                for (h, cards) in hand_cards().iter().enumerate() {
                    if cards.iter().any(|c| board.contains(c)) {
                        continue;
                    }
                    let row = &bytes[at + used * (n - 1)..at + (used + 1) * (n - 1)];
                    used += 1;
                    let rest: f32 = row.iter().map(|&b| f32::from(b) / 255.0).sum();
                    let norm = rest.max(1.0);
                    mock[h * n] = (1.0 - rest).max(0.0) / norm;
                    row.iter().enumerate().for_each(|(a, &b)| mock[h * n + a + 1] = f32::from(b) / 255.0 / norm);
                }
                assert_eq!(used, live, "fixture hand count");
                at += live * (n - 1);
                RiverSpot { path, board, mock, n_actions: n }
            })
            .collect()
    })
}

fn threads() -> usize {
    std::thread::available_parallelism().map_or(4, |n| n.get()).min(8)
}

fn model(a: Archetype) -> ProfileModel {
    ProfileModel { profile: Profile::preset(a) }
}

fn cfg(a: Archetype, hero: Seat) -> BrConfig {
    BrConfig { exploiting: hero, threads: threads(), sampling: Sampling::plan(Street::River, 1), want_equity: false, want_opponent_evs: false, archetype: a }
}

fn full(board: &[u8]) -> Vec<f32> {
    let mut v = vec![1f32; HANDS];
    harness::mask(&mut v, board);
    v
}

/// Best response from the river's first node with both ranges uniform; the result at `at`.
fn br(a: Archetype, hero: Seat, spot: &RiverSpot, at: &[String]) -> NodeResult {
    let v = full(&spot.board);
    let all = solve_street_from(&tree::hu_100(), at, &model(a), &Realization::identity(), &cfg(a, hero), (v.clone(), v), true, &AtomicBool::new(false), &|_| {}).expect("river pass");
    all.into_iter().find(|r| r.path == at).expect("node")
}

fn strengths(board: &[u8], hands: &[u32]) -> Vec<u16> {
    let ev = Evaluator::new();
    let b: [u8; 5] = board.try_into().expect("river board");
    hands.iter().map(|&h| ev.omaha_brute(hand_cards()[h as usize], b)).collect()
}

/// (share of the betting weight held by the weaker half of hero's hands, mean bet frequency of the
/// hands between the 50th and 75th strength percentile). Action 0 is the check.
fn leak_measures(r: &NodeResult, board: &[u8]) -> (f64, f64) {
    let s = strengths(board, &r.hands);
    let mut order: Vec<usize> = (0..s.len()).collect();
    order.sort_by_key(|&i| s[i]);
    let n = order.len() as f64;
    let na = r.actions.len();
    let (mut bet_all, mut bet_low, mut mid_w, mut mid_bet) = (0.0, 0.0, 0.0, 0.0);
    for (rank, &i) in order.iter().enumerate() {
        let pct = rank as f64 / n;
        let bet: f64 = r.freqs[i * na + 1..(i + 1) * na].iter().map(|&f| f64::from(f)).sum();
        let w = f64::from(r.reach[i]);
        bet_all += w * bet;
        if pct < 0.5 {
            bet_low += w * bet;
        } else if pct < 0.75 {
            mid_w += w;
            mid_bet += w * bet;
        }
    }
    (bet_low / bet_all.max(1e-12), mid_bet / mid_w)
}

#[test]
fn known_leaks_are_found() {
    let mut worst = [f64::INFINITY; 3];
    for (i, spot) in spots().iter().enumerate() {
        let at: Vec<String> = spot.path.iter().cloned().chain(["x".to_string()]).collect();
        let m = |a| leak_measures(&br(a, Seat::Sb, spot, &at), &spot.board);
        let (nit, station, tag) = (m(Archetype::Nit), m(Archetype::Station), m(Archetype::Tag));
        println!("spot {i}: bluff share nit {:.3} station {:.3} tag {:.3}; mid-strength bet freq nit {:.3} station {:.3}", nit.0, station.0, tag.0, nit.1, station.1);
        // Fewer bluffs against the station: at least 2x higher share against the nit.
        assert!(nit.0 >= 2.0 * station.0, "spot {i}: bluff share nit {} vs station {}", nit.0, station.0);
        // Thinner value against the station.
        assert!(station.1 > nit.1, "spot {i}: mid-strength bets station {} vs nit {}", station.1, nit.1);
        // More bluffs against the nit than against the TAG.
        assert!(nit.0 > tag.0, "spot {i}: bluff share nit {} vs tag {}", nit.0, tag.0);
        worst[0] = worst[0].min(nit.0 / station.0.max(1e-9));
        worst[1] = worst[1].min(station.1 - nit.1);
        worst[2] = worst[2].min(nit.0 - tag.0);
    }
    println!("tightest margins: nit/station bluff ratio {:.2}, station-nit thin value {:.3}, nit-tag bluff share {:.3}", worst[0], worst[1], worst[2]);
}

struct CheckCall;
impl HeroPolicy for CheckCall {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        for (a, act) in ctx.view.actions.iter().enumerate() {
            if matches!(act.kind, ActionKind::Check | ActionKind::Call) {
                out[a * HANDS..(a + 1) * HANDS].fill(1.0);
            }
        }
    }
}

/// The archetype's own policy played by hero.
struct Mirror(ProfileModel);
impl HeroPolicy for Mirror {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        self.0.policy(ctx, out);
    }
}

struct Mock<'a>(&'a RiverSpot);
impl HeroPolicy for Mock<'_> {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        let s = self.0;
        if ctx.view.to_call > 0.0 {
            // The fixture holds the first decision only; later ones call.
            return CheckCall.policy(ctx, out);
        }
        assert_eq!(ctx.view.actions.len(), s.n_actions, "mock fixture and tree disagree on the actions");
        for h in (0..HANDS).filter(|&h| ctx.reach[h] > 0.0) {
            for a in 0..s.n_actions {
                out[a * HANDS + h] = s.mock[h * s.n_actions + a];
            }
        }
    }
}

#[test]
fn best_response_is_at_least_every_fixed_alternative() {
    for (name, a) in ARCHETYPES {
        for (i, spot) in spots().iter().enumerate().take(1) {
            let best = br(a, Seat::Bb, spot, &spot.path).summary_ev;
            let ev = |p: &dyn HeroPolicy| evaluate_fixed(&tree::hu_100(), &spot.path, &model(a), p, &cfg(a, Seat::Bb)).expect("fixed").summary_ev;
            let (cc, mirror, mock) = (ev(&CheckCall), ev(&Mirror(model(a))), ev(&Mock(spot)));
            println!("{name:8} spot {i}: BR {best:+.4}  check/call {cc:+.4}  mirror {mirror:+.4}  mock {mock:+.4}");
            for (what, v) in [("check/call", cc), ("mirror", mirror), ("mock", mock)] {
                assert!(best >= v - 1e-6, "{name} spot {i}: BR {best} below {what} {v}");
            }
        }
    }
}

#[test]
fn simulation_agrees_with_computation() {
    let spot = &spots()[0];
    let at: Vec<String> = spot.path.iter().cloned().chain(["x".to_string()]).collect();
    for (name, a) in ARCHETYPES {
        let mut sim = Sim::new(a, Seat::Sb, Sampling::plan(Street::River, 1), threads());
        sim.seed_street(&spot.path).expect("river pass");
        let computed = sim.node(&at).expect("hero node").summary_ev;
        let mut rng = Rng(7);
        let v = sim.simulate(&mut rng, &at, 40_000).expect("simulate");
        let (m, se) = mean_se(&v);
        println!("{name:8} computed {computed:+.3}, simulated {m:+.3} +- {se:.3} ({} hands)", v.len());
        // Exact pass: no root error to add.
        assert!((m - computed).abs() <= 3.0 * se, "{name}: simulated {m} +- {se} against computed {computed}");
    }
}
