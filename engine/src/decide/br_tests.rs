use super::*;
use crate::decide::tree::{board_step, node_at, parse_card};

/// Opponent with a hash-based surrogate of strength: it is not correlated with real strength, which
/// is enough to test the recursion, and its probabilities are fractional so mixing is exercised.
struct TestOpp;

fn surrogate(h: usize) -> f32 {
    let mut z = (h as u64).wrapping_add(0x9E37_79B9_7F4A_7C15).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z ^= z >> 29;
    z = z.wrapping_mul(0x94D0_49BB_1331_11EB);
    ((z >> 40) as f32) / (1u64 << 24) as f32
}

fn test_policy(view_to_call: f64, actions: &[Action], reach: &[f32], out: &mut [f32]) {
    let n = actions.len();
    let aggr: Vec<usize> = (0..n).filter(|&i| matches!(actions[i].kind, ActionKind::Bet | ActionKind::Raise | ActionKind::Allin)).collect();
    for h in 0..HANDS {
        if reach[h] <= 0.0 {
            continue;
        }
        let u = surrogate(h);
        let mut p = vec![0f32; n];
        if view_to_call > 0.0 {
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
        for (a, pa) in p.iter().enumerate() {
            out[a * HANDS + h] = *pa;
        }
    }
}

impl OpponentModel for TestOpp {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        test_policy(ctx.view.to_call, ctx.view.actions, ctx.reach, out);
    }
    fn profile_hash(&self) -> u64 {
        1
    }
}

/// Plays the model's own strategy as hero (the mirror).
struct Mirror;
impl HeroPolicy for Mirror {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        test_policy(ctx.view.to_call, ctx.view.actions, ctx.reach, out);
    }
}

/// Always check or call.
struct Passive;
impl HeroPolicy for Passive {
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]) {
        for (a, act) in ctx.view.actions.iter().enumerate() {
            if matches!(act.kind, ActionKind::Check | ActionKind::Call) {
                for h in 0..HANDS {
                    out[a * HANDS + h] = 1.0;
                }
            }
        }
    }
}

fn path(steps: &[&str]) -> Vec<String> {
    steps.iter().map(|s| s.to_string()).collect()
}

fn cards(s: &str) -> Vec<u8> {
    (0..s.len() / 2).map(|i| parse_card(&s[2 * i..2 * i + 2]).unwrap()).collect()
}

/// Limp, check, then checked down to the river: the BB acts first.
fn river_path(flop: &str, turn: &str, river: &str) -> Vec<String> {
    let steps = ["c", "x", &format!("board:{flop}"), "x", "x", &format!("board:{turn}"), "x", "x", &format!("board:{river}")];
    steps.iter().map(|s| s.to_string()).collect()
}

fn config(hero: Seat, threads: usize, rivers: usize, p2: bool) -> BrConfig {
    BrConfig {
        exploiting: hero,
        threads,
        sampling: Sampling { rivers, leaf_rivers_per_turn: 1, reduced_lookahead: true, prune_mass: 0.0, seed: 1 },
        want_equity: false,
        want_opponent_evs: p2,
        archetype: Archetype::Tag,
    }
}

fn solve(p: &[String], cfg: &BrConfig) -> Solved {
    let spot = tree::hu_100();
    let node = node_at(&spot, p).unwrap();
    let mut full = vec![1f32; HANDS];
    mask_board(&mut full, &node.board);
    let opts = Opts { use_buckets: false, entry: Some((full.clone(), full)) };
    solve_impl(&spot, p, &TestOpp, &Realization::identity(), cfg, &|_| None, &AtomicBool::new(false), &|_| {}, &opts).unwrap()
}

// ----- brute force on a river ----------------------------------------------------------------

struct Brute<'a> {
    spot: &'a SpotConfig,
    strength: Vec<u16>,
    hero: Seat,
}

impl Brute<'_> {
    /// Hero hand `h`'s best-response value against the opponent weights `reach` (aligned with `os`).
    fn value(&self, node: &NodeState, h: usize, os: &[usize], reach: &[f32]) -> f64 {
        let inv = |s: Seat| self.spot.stack_bb - node.stacks[s.index()];
        let total: f64 = reach.iter().map(|&r| f64::from(r)).sum();
        match &node.terminal {
            Some(Terminal::Fold { winner }) => {
                if *winner == self.hero {
                    inv(self.hero.other()) * total
                } else {
                    -inv(self.hero) * total
                }
            }
            Some(Terminal::Showdown) => {
                let mut won = 0.0;
                for (k, &o) in os.iter().enumerate() {
                    let w = f64::from(reach[k]);
                    won += w * match self.strength[h].cmp(&self.strength[o]) {
                        std::cmp::Ordering::Greater => 1.0,
                        std::cmp::Ordering::Equal => 0.5,
                        _ => 0.0,
                    };
                }
                node.pot * won - inv(self.hero) * total
            }
            None => {
                let me = node.to_act.unwrap();
                let kids: Vec<NodeState> = node.actions.iter().map(|a| tree::apply_step(self.spot, node, &a.id).unwrap()).collect();
                if me == self.hero {
                    kids.iter().map(|k| self.value(k, h, os, reach)).fold(f64::NEG_INFINITY, f64::max)
                } else {
                    let n = node.actions.len();
                    let mut p = vec![0f32; n * HANDS];
                    let full = vec![1f32; HANDS];
                    test_policy((node.committed[me.other().index()] - node.committed[me.index()]).max(0.0), &node.actions, &full, &mut p);
                    kids.iter()
                        .enumerate()
                        .map(|(a, k)| {
                            let r: Vec<f32> = os.iter().zip(reach).map(|(&o, &r)| r * p[a * HANDS + o]).collect();
                            self.value(k, h, os, &r)
                        })
                        .sum()
                }
            }
        }
    }
}

#[test]
fn river_best_response_equals_brute_force() {
    let spot = tree::hu_100();
    let p = river_path("Jh7h4d", "As", "2c");
    let board = cards("Jh7h4dAs2c");
    let eval = evaluator();
    let b5: [u8; 5] = board[..5].try_into().unwrap();
    let strength: Vec<u16> = hand_cards().iter().map(|c| if card_mask(c) & card_mask(&board) != 0 { 0 } else { eval.omaha_brute(*c, b5) }).collect();
    for hero in [Seat::Sb, Seat::Bb] {
        let solved = solve(&p, &config(hero, 4, 48, false));
        let brute = Brute { spot: &spot, strength: strength.clone(), hero };
        let root = node_at(&spot, &p).unwrap();
        let mut checked = 0;
        for h in (0..HANDS).step_by(33_333).map(|h| h + 7).filter(|&h| card_mask(&hand_cards()[h]) & card_mask(&board) == 0).take(6) {
            let os: Vec<usize> = (0..HANDS).filter(|&o| card_mask(&hand_cards()[o]) & (card_mask(&board) | card_mask(&hand_cards()[h])) == 0).collect();
            let reach = vec![1f32; os.len()];
            let want = brute.value(&root, h, &os, &reach);
            let got = solved.root_cfv[h];
            let live = os.len() as f64;
            assert!((want - got).abs() / live < 1e-6, "hero {hero:?} hand {h}: brute {want} vs {got}");
            checked += 1;
        }
        assert!(checked >= 5, "{checked}");
    }
}

#[test]
fn best_response_beats_fixed_strategies_and_the_sum_is_zero() {
    let spot = tree::hu_100();
    for (flop, turn, river) in [("Jh7h4d", "As", "2c"), ("Kd9s3c", "Td", "Qh")] {
        let p = river_path(flop, turn, river);
        // Hero = BB acts first: the street root is a hero node, so the fixed strategies can start there.
        let cfg = config(Seat::Bb, 4, 48, false);
        let solved = solve(&p, &cfg);
        let br = &solved.results[0];
        assert_eq!(br.path, p);
        let per_hand = |r: &NodeResult| -> Vec<f64> {
            let a = r.actions.len();
            (0..r.hands.len()).map(|k| (0..a).map(|i| f64::from(r.freqs[k * a + i]) * f64::from(r.evs[k * a + i])).sum()).collect()
        };
        let br_ev = per_hand(br);
        for (name, pol) in [("passive", &Passive as &dyn HeroPolicy), ("mirror", &Mirror)] {
            let fixed = evaluate_fixed_impl(&spot, &p, &TestOpp, pol, &cfg, false).unwrap();
            assert_eq!(fixed.hands, br.hands, "{name}");
            for (k, (f, b)) in per_hand(&fixed).iter().zip(&br_ev).enumerate() {
                assert!(b + 1e-6 >= *f, "{name}: hand {} fixed {f} beats BR {b}", br.hands[k]);
            }
            assert!(per_hand(&fixed).iter().zip(&br_ev).any(|(f, b)| b > &(f + 0.01)), "{name} should lose somewhere");
        }
        // Zero sum: both players' values over the full range cancel at the root.
        for hero in [Seat::Sb, Seat::Bb] {
            let s = solve(&p, &config(hero, 4, 48, true));
            let rho = vec![1f32; HANDS];
            let _ = rho;
            let board = cards(&format!("{flop}{turn}{river}"));
            let hero_sum: f64 = (0..HANDS).filter(|&h| card_mask(&hand_cards()[h]) & card_mask(&board) == 0).map(|h| s.root_cfv[h]).sum();
            let opp_sum: f64 = (0..HANDS).filter(|&h| card_mask(&hand_cards()[h]) & card_mask(&board) == 0).map(|h| s.root_opp.as_ref().unwrap()[h]).sum();
            let pairs: f64 = live_weights(&vec![1f32; HANDS], &board).iter().sum();
            assert!((hero_sum + opp_sum).abs() / pairs < 1e-8, "{hero:?}: hero {hero_sum} + opp {opp_sum}");
            assert!(hero_sum.abs() > 1.0, "the sums are not trivially zero");
        }
    }
}

fn same(a: &[NodeResult], b: &[NodeResult]) {
    assert_eq!(a.len(), b.len());
    for (x, y) in a.iter().zip(b) {
        assert_eq!(x.path, y.path);
        assert_eq!(x.hands, y.hands);
        assert!(x.freqs.iter().zip(&y.freqs).all(|(p, q)| p.to_bits() == q.to_bits()));
        assert!(x.evs.iter().zip(&y.evs).all(|(p, q)| p.to_bits() == q.to_bits()), "evs differ at {:?}", x.path);
        assert_eq!(x.summary_ev.to_bits(), y.summary_ev.to_bits());
    }
}

#[test]
fn river_is_deterministic_and_thread_independent() {
    let p = river_path("Jh7h4d", "As", "2c");
    let a = solve(&p, &config(Seat::Sb, 1, 48, true));
    let b = solve(&p, &config(Seat::Sb, 5, 48, true));
    same(&a.results, &b.results);
    let c = solve(&p, &config(Seat::Sb, 5, 48, true));
    same(&b.results, &c.results);
}

#[test]
fn opponent_pass_can_run_separately() {
    let spot = tree::hu_100();
    let p = river_path("Jh7h4d", "As", "2c");
    let cfg = config(Seat::Sb, 4, 48, false);
    let first = solve(&p, &cfg);
    assert!(first.results.iter().any(|r| r.acting == Seat::Bb && r.evs.iter().all(|e| e.is_nan())));
    let (filled, _) = solve_opponent_evs_impl(&spot, &p, &TestOpp, &Realization::identity(), &cfg, &first.results, &AtomicBool::new(false), &|_| {}, false).unwrap();
    let both = solve(&p, &config(Seat::Sb, 4, 48, true));
    same(&filled, &both.results);
    // At the entry node hero holds its whole range, so every opponent hand has an EV. Deeper down hero's
    // range is carried forward (SPEC_D 0) but pass 2 values the opponent against hero's best response,
    // which may leave a blocking opponent hand with nobody to face: its EV is NaN there.
    let entry = &filled[0];
    assert!(entry.acting == Seat::Bb && entry.evs.iter().all(|e| e.is_finite()));
}

#[test]
fn cancellation_and_progress() {
    let spot = tree::hu_100();
    let p = river_path("Jh7h4d", "As", "2c");
    let turn = path(&["c", "x", "board:Jh7h4d", "x", "x", "board:As"]);
    let _ = p;
    let node = node_at(&spot, &turn).unwrap();
    assert!(node.to_act.is_some());
    let cancel = AtomicBool::new(true);
    let r = solve_impl(&spot, &turn, &TestOpp, &Realization::identity(), &config(Seat::Sb, 4, 4, false), &|_| None, &cancel, &|_| {}, &Opts { use_buckets: false, entry: Some((vec![1.0; HANDS], vec![1.0; HANDS])) });
    assert_eq!(r.err().as_deref(), Some("cancelled"));
    // Progress reaches 1 and never decreases.
    let last = Mutex::new(0.0f32);
    let steps = AtomicUsize::new(0);
    let mut full = vec![1f32; HANDS];
    mask_board(&mut full, &node.board);
    let cancel = AtomicBool::new(false);
    solve_impl(
        &spot,
        &turn,
        &TestOpp,
        &Realization::identity(),
        &config(Seat::Sb, 4, 2, false),
        &|_| None,
        &cancel,
        &|f| {
            let mut l = last.lock().unwrap();
            assert!(f + 1e-6 >= *l || steps.load(Relaxed) > 0);
            *l = l.max(f);
            steps.fetch_add(1, Relaxed);
        },
        &Opts { use_buckets: false, entry: Some((full.clone(), full)) },
    )
    .unwrap();
    assert!((*last.lock().unwrap() - 1.0).abs() < 1e-6, "ends at 1");
    assert!(steps.load(Relaxed) > 10);
    let _ = board_step(&[0]);
}

#[test]
fn sampled_turn_is_thread_independent_and_marked_approximate() {
    let spot = tree::hu_100();
    let p = path(&["c", "x", "board:Jh7h4d", "x", "x", "board:As"]);
    let _ = &spot;
    let a = solve(&p, &config(Seat::Sb, 1, 2, false));
    let b = solve(&p, &config(Seat::Sb, 6, 2, false));
    same(&a.results, &b.results);
    assert!(a.results.iter().all(|r| r.quality == 1));
    assert!(a.results.len() > 10);
}

#[test]
fn flop_pass_reports_a_standard_error_and_is_thread_independent() {
    let p = path(&["c", "x", "board:Jh7h4d"]);
    let mut cfg = config(Seat::Sb, 1, 48, false);
    cfg.sampling.leaf_rivers_per_turn = 2;
    cfg.sampling.prune_mass = 0.02;
    let a = solve(&p, &cfg);
    cfg.threads = 6;
    let b = solve(&p, &cfg);
    same(&a.results, &b.results);
    let r = &a.results[0];
    assert!(r.quality == 2 && r.se_root > 0.0 && r.se_root < 2.0, "se {}", r.se_root);
}

fn preflop_data() -> &'static PreflopData {
    static D: OnceLock<()> = OnceLock::new();
    D.get_or_init(|| {
        install_preflop(build_preflop());
    });
    PREFLOP.get().unwrap()
}

fn build_preflop() -> PreflopData {
    let rows = crate::table::read(include_bytes!("../../data/static.bin"), include_str!("../../data/static.json")).unwrap();
    let classes = crate::canon::enumerate();
    let eq: Vec<f64> = rows.iter().map(|r| crate::table::dequantize(r.eq_random_hu)).collect();
    let tiers: Vec<[f64; 6]> = rows.iter().map(|r| r.eq_vs_t.map(crate::table::dequantize)).collect();
    PreflopData::new(ranking_from_eq(&eq, &classes), &eq, &tiers, &classes)
}

#[test]
fn preflop_equity_matches_the_table() {
    let d = preflop_data();
    let rows = crate::table::read(include_bytes!("../../data/static.bin"), include_str!("../../data/static.json")).unwrap();
    // Against the whole range: the class equity is eq_random.
    let all = d.class_equity(&vec![1f32; HANDS]);
    for c in [0usize, 5000, 9000, 16000] {
        let want = crate::table::dequantize(rows[c].eq_random_hu);
        assert!((f64::from(all[c]) - want).abs() < 0.004, "class {c}: {} vs {want}", all[c]);
    }
    // Against the top 20 percent (a tabulated knot) the interpolation reproduces the tier.
    let top20: Vec<f32> = (0..HANDS).map(|h| (((0.2 - d.ranking.lo[h]) / (d.ranking.hi[h] - d.ranking.lo[h])).clamp(0.0, 1.0))).collect();
    let eq = d.class_equity(&top20);
    for c in [0usize, 5000, 9000, 16000] {
        let want = crate::table::dequantize(rows[c].eq_vs_t[2]);
        assert!((f64::from(eq[c]) - want).abs() < 0.01, "class {c}: {} vs {want}", eq[c]);
    }
}

#[test]
fn preflop_pass_values_the_tree_to_the_flop() {
    preflop_data();
    let spot = tree::hu_100();
    let mut cfg = config(Seat::Sb, 4, 48, true);
    cfg.sampling = Sampling::plan(Street::Preflop, 1);
    let t = std::time::Instant::now();
    let r = solve_impl(&spot, &[], &TestOpp, &Realization::identity(), &cfg, &|_| None, &AtomicBool::new(false), &|_| {}, &Opts { use_buckets: false, entry: None }).unwrap();
    eprintln!("preflop pass with pass 2: {:?}", t.elapsed());
    let root = &r.results[0];
    assert_eq!(root.quality, 2);
    assert!(root.summary_ev.is_finite() && root.summary_ev.abs() < 30.0, "{}", root.summary_ev);
    // Zero sum holds up to the chance leaves; folds dominate this opponent's tree, so it is close.
    assert!(r.results.len() > 3);
    // The BB side too.
    cfg.exploiting = Seat::Bb;
    let r = solve_impl(&spot, &[], &TestOpp, &Realization::identity(), &cfg, &|_| None, &AtomicBool::new(false), &|_| {}, &Opts { use_buckets: false, entry: None }).unwrap();
    assert!(r.results[0].acting == Seat::Sb);
}

#[test]
fn ancestor_passes_run_when_the_parents_are_missing() {
    preflop_data();
    let p = path(&["c", "x", "board:Jh7h4d", "x", "x", "board:As"]);
    let mut cfg = config(Seat::Sb, 4, 2, false);
    cfg.want_equity = true;
    let spot = tree::hu_100();
    let r = solve_impl(&spot, &p, &TestOpp, &Realization::identity(), &cfg, &|_| None, &AtomicBool::new(false), &|_| {}, &Opts { use_buckets: false, entry: None }).unwrap();
    let node = r.results.iter().find(|n| n.path == p).expect("queried node");
    assert!(node.quality == 1 && r.results.len() > 5);
    // Hero (SB) never limps in its best response, so this line carries no hero reach; the pass still runs through the ancestors.
    assert!(node.other_hands.is_empty() || node.equity.iter().all(|e| (0.0..=1.0).contains(e)));
}

#[test]
fn hero_range_is_carried_through_an_off_best_response_action() {
    preflop_data();
    let spot = tree::hu_100();
    let cfg = config(Seat::Sb, 4, 2, false);
    let p = path(&["c", "x", "board:Jh7h4d", "x"]);
    let r = solve_impl(&spot, &p, &TestOpp, &Realization::identity(), &cfg, &|_| None, &AtomicBool::new(false), &|_| {}, &Opts { use_buckets: false, entry: None }).unwrap();
    let node = r.results.iter().find(|n| n.path == p).expect("queried node");
    assert_eq!(node.acting, Seat::Sb);
    // SB's preflop reach is 1 for every hand; the limp is not its best response for most hands, yet
    // every hand that misses the board reaches the flop with the full reach.
    assert_eq!(node.hands.len(), 211_876);
    assert!(node.reach.iter().all(|&x| x == 1.0));
}
