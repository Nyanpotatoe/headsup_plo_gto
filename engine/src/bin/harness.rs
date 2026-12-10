//! Archetype harness (SPEC_D 6): hero plays the best response against each preset, the opponent
//! samples its policy, hands are played to the river on sampled deals.
//!
//! `cargo run --release --bin harness -- [--hands N] [--flops F] [--seed S] [--threads T] [--seat sb|bb] [--archetypes nit,tag,..] [--check]`
//!
//! A hand starts at a flop of a single-raised pot with both ranges uniform (the pot is 7 bb, both
//! players have put in 3.5). Hero's actions come from best-response passes on the flop, the turn card
//! and the river card that were dealt; the opponent's from the model at the same nodes. The result is
//! hero's profit from the flop on, in bb per 100 flops, with its standard error (hands on the same
//! flop are not independent, so the error is a lower bound for new flops).
//!
//! Cost control: the flop pass uses 2 sampled rivers per turn card, each turn pass 4 sampled rivers
//! (quality 1, approximate), the river passes are exact. To keep the number of passes small, each
//! flop deals its turn from 3 pre-drawn cards and each turn its river from 4. `--check` instead
//! compares the computed root EV with a simulation on one exact turn spot (all 48 rivers).
#![allow(dead_code)]
use plo4_engine::decide::{
    bucket::hand_cards,
    br::{solve_street, solve_street_from, BrConfig, NodeResult, Sampling},
    opponent::ProfileModel,
    realization::Realization,
    tree, Archetype, NodeState, Profile, Seat, SpotConfig, Terminal,
};
use plo4_engine::{canon::HANDS, eval::Evaluator, rng::Rng};
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub const ARCHETYPES: [(&str, Archetype); 5] =
    [("nit", Archetype::Nit), ("tag", Archetype::Tag), ("lag", Archetype::Lag), ("station", Archetype::Station), ("maniac", Archetype::Maniac)];

/// Draws from a discrete weighted list of hands.
pub struct Cdf {
    hands: Vec<u32>,
    cum: Vec<f64>,
}

impl Cdf {
    pub fn new(hands: &[u32], reach: &[f32]) -> Cdf {
        let mut acc = 0.0;
        let cum = reach.iter().map(|&r| { acc += f64::from(r); acc }).collect();
        Cdf { hands: hands.to_vec(), cum }
    }
    pub fn draw(&self, rng: &mut Rng) -> usize {
        let x = (rng.next_u64() >> 11) as f64 / (1u64 << 53) as f64 * self.cum.last().copied().unwrap_or(0.0);
        self.hands[self.cum.partition_point(|&c| c <= x).min(self.hands.len() - 1)] as usize
    }
}

pub struct Sim {
    pub spot: SpotConfig,
    pub model: ProfileModel,
    pub cfg: BrConfig,
    pub real: Realization,
    pub cache: HashMap<Vec<String>, Arc<NodeResult>>,
    eval: Evaluator,
    /// Cards a turn / a river is drawn from, per board (a limit on the number of passes).
    pub turn_pool: usize,
    pub river_pool: usize,
    pub seed: u64,
    pub passes: usize,
    pub verbose: bool,
}

fn board_hash(board: &[u8]) -> u64 {
    board.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, &c| (h ^ u64::from(c)).wrapping_mul(0x100_0000_01b3))
}

fn share(a: &[u8; 4], b: &[u8; 4]) -> bool {
    a.iter().any(|x| b.contains(x))
}

impl Sim {
    pub fn new(a: Archetype, hero: Seat, sampling: Sampling, threads: usize) -> Sim {
        Sim {
            spot: tree::hu_100(),
            model: ProfileModel { profile: Profile::preset(a) },
            cfg: BrConfig { exploiting: hero, threads, sampling, want_equity: false, want_opponent_evs: false, archetype: a },
            real: Realization::identity(),
            cache: HashMap::new(),
            eval: Evaluator::new(),
            turn_pool: 3,
            river_pool: 4,
            seed: 1,
            passes: 0,
            verbose: false,
        }
    }

    /// Solves the street of `path` from uniform ranges on both sides and caches every node of it.
    pub fn seed_street(&mut self, path: &[String]) -> Result<(), String> {
        let node = tree::node_at(&self.spot, path)?;
        let mut full = vec![1f32; HANDS];
        mask(&mut full, &node.board);
        let res = solve_street_from(&self.spot, path, &self.model, &self.real, &self.cfg, (full.clone(), full), true, &AtomicBool::new(false), &|_| {})?;
        self.passes += 1;
        res.into_iter().for_each(|r| { self.cache.insert(r.path.clone(), Arc::new(r)); });
        Ok(())
    }

    /// The result at `path`, solving its street first when it is not cached.
    pub fn node(&mut self, path: &[String]) -> Result<Arc<NodeResult>, String> {
        if let Some(r) = self.cache.get(path) {
            return Ok(r.clone());
        }
        let cache = &self.cache;
        let t = std::time::Instant::now();
        let res = solve_street(&self.spot, path, &self.model, &self.real, &self.cfg, &|p| cache.get(p).cloned(), &AtomicBool::new(false), &|_| {})?;
        self.passes += 1;
        if self.verbose {
            eprintln!("  pass {} ({} steps) {:.1} s", self.passes, path.len(), t.elapsed().as_secs_f64());
        }
        res.into_iter().for_each(|r| { self.cache.insert(r.path.clone(), Arc::new(r)); });
        self.cache.get(path).cloned().ok_or_else(|| "node missing from its pass".to_string())
    }

    /// Hero's and the opponent's samplers at a node (their reach there).
    pub fn start(&mut self, path: &[String]) -> Result<(Cdf, Cdf), String> {
        let r = self.node(path)?;
        let acting = Cdf::new(&r.hands, &r.reach);
        let other = Cdf::new(&r.other_hands, &r.other_reach);
        Ok(if r.acting == self.cfg.exploiting { (acting, other) } else { (other, acting) })
    }

    fn pool(&self, board: &[u8], k: usize) -> Vec<u8> {
        let mut deck: Vec<u8> = (0..52u8).filter(|c| !board.contains(c)).collect();
        let mut rng = Rng(self.seed ^ board_hash(board));
        for i in 0..deck.len() {
            let j = i + rng.below(deck.len() - i);
            deck.swap(i, j);
        }
        deck.truncate(k);
        deck
    }

    /// Plays one hand from the node at `path` with hero holding `h` and the opponent `o`; returns
    /// hero's profit from the start of the hand in bb, `None` if the line left the solved tree.
    pub fn play(&mut self, rng: &mut Rng, path: &[String], h: usize, o: usize) -> Result<Option<f64>, String> {
        let cards = hand_cards();
        let hero = self.cfg.exploiting;
        let mut path = path.to_vec();
        let mut node = tree::node_at(&self.spot, &path)?;
        loop {
            if let Some(t) = &node.terminal {
                return Ok(Some(self.payoff(&node, t, &cards[h], &cards[o])));
            }
            let Some(actor) = node.to_act else {
                // A board card is due (all-in or the street is over).
                let k = if node.board.len() == 3 { self.turn_pool } else if node.board.len() == 4 { self.river_pool } else { 52 };
                let pool: Vec<u8> = self.pool(&node.board, k).into_iter().filter(|c| !cards[h].contains(c) && !cards[o].contains(c)).collect();
                if pool.is_empty() {
                    return Ok(None);
                }
                path.push(tree::board_step(&[pool[rng.below(pool.len())]]));
                node = tree::apply_step(&self.spot, &node, path.last().expect("step"))?;
                continue;
            };
            let res = self.node(&path)?;
            let hand = if actor == hero { h } else { o };
            let Ok(pos) = res.hands.binary_search(&(hand as u32)) else { return Ok(None) };
            let n = res.actions.len();
            let row = &res.freqs[pos * n..(pos + 1) * n];
            let x = (rng.next_u64() >> 40) as f32 / (1u64 << 24) as f32 * row.iter().sum::<f32>();
            let mut acc = 0.0;
            let a = row.iter().position(|&f| { acc += f; x < acc }).unwrap_or(n - 1);
            path.push(res.actions[a].clone());
            node = tree::apply_step(&self.spot, &node, &path[path.len() - 1])?;
        }
    }

    fn payoff(&self, node: &NodeState, t: &Terminal, hero_hand: &[u8; 4], opp_hand: &[u8; 4]) -> f64 {
        let inv = |s: Seat| self.spot.stack_bb - node.stacks[s.index()];
        let (hero, opp) = (self.cfg.exploiting, self.cfg.exploiting.other());
        match t {
            Terminal::Fold { winner } => if *winner == hero { inv(opp) } else { -inv(hero) },
            Terminal::Showdown => {
                let board: [u8; 5] = node.board[..5].try_into().expect("river board");
                let (a, b) = (self.eval.omaha_brute(*hero_hand, board), self.eval.omaha_brute(*opp_hand, board));
                match a.cmp(&b) {
                    std::cmp::Ordering::Greater => inv(opp),
                    std::cmp::Ordering::Less => -inv(hero),
                    std::cmp::Ordering::Equal => 0.0,
                }
            }
        }
    }

    /// Samples `n` hands from `start` (hero's hand by its reach, then the opponent's among the hands
    /// compatible with it) and plays them. Returns the profits of the hands that completed.
    pub fn simulate(&mut self, rng: &mut Rng, start: &[String], n: usize) -> Result<Vec<f64>, String> {
        let (hero_cdf, opp_cdf) = self.start(start)?;
        let cards = hand_cards();
        let mut out = Vec::with_capacity(n);
        for _ in 0..n {
            let h = hero_cdf.draw(rng);
            let o = (0..200).map(|_| opp_cdf.draw(rng)).find(|&o| !share(&cards[h], &cards[o]));
            if let Some(o) = o {
                if let Some(v) = self.play(rng, start, h, o)? {
                    out.push(v);
                }
            }
        }
        Ok(out)
    }
}

pub fn mask(v: &mut [f32], board: &[u8]) {
    let cards = hand_cards();
    for (h, x) in v.iter_mut().enumerate() {
        if cards[h].iter().any(|c| board.contains(c)) {
            *x = 0.0;
        }
    }
}

/// Mean and standard error of the mean.
pub fn mean_se(x: &[f64]) -> (f64, f64) {
    let n = x.len() as f64;
    let m = x.iter().sum::<f64>() / n;
    let var = x.iter().map(|v| (v - m) * (v - m)).sum::<f64>() / (n - 1.0).max(1.0);
    (m, (var / n).sqrt())
}

fn arg<T: std::str::FromStr>(args: &[String], flag: &str, default: T) -> T {
    args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(default)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let hands: usize = arg(&args, "--hands", 4000);
    let flops: usize = arg(&args, "--flops", 4);
    let seed: u64 = arg(&args, "--seed", 1);
    let threads: usize = arg(&args, "--threads", 7);
    let hero = if arg(&args, "--seat", "sb".to_string()) == "bb" { Seat::Bb } else { Seat::Sb };
    let sampling = |rivers: usize| Sampling { rivers, leaf_rivers_per_turn: 2, reduced_lookahead: true, prune_mass: 0.0, seed };
    let t0 = std::time::Instant::now();

    if args.iter().any(|a| a == "--check") {
        // One exact turn spot: computed root EV against the simulation (SPEC_D 6, test 3).
        for (name, a) in ARCHETYPES {
            let mut sim = Sim::new(a, Seat::Sb, sampling(48), threads);
            sim.river_pool = 48;
            let spot: Vec<String> = ["r100", "c", "board:Jh7h4d", "x", "x", "board:As", "x"].iter().map(|s| s.to_string()).collect();
            let entry = &spot[..spot.len() - 1];
            sim.seed_street(entry).expect("turn pass");
            let computed = sim.node(&spot).expect("node").summary_ev;
            let n: usize = arg(&args, "--sims", 40000);
            let v = sim.simulate(&mut Rng(seed), &spot, n).expect("simulate");
            let (m, se) = mean_se(&v);
            println!("{name}: turn node computed {computed:.3} bb, simulated {m:.3} +- {se:.3} bb ({} hands), z {:.2}  [{:.0} s]", v.len(), (m - computed) / se, t0.elapsed().as_secs_f64());
        }
        return;
    }

    let only: String = arg(&args, "--archetypes", "nit,tag,lag,station,maniac".to_string());
    println!("hero {hero:?}, {flops} flops, {hands} hands per archetype, flop 2 rivers per turn, turn 4 rivers, river exact");
    for (name, a) in ARCHETYPES.into_iter().filter(|(n, _)| only.split(',').any(|o| o == *n)) {
        let mut sim = Sim::new(a, hero, sampling(4), threads);
        sim.verbose = true;
        let mut rng = Rng(seed ^ 0xA5A5);
        let mut all = vec![];
        for f in 0..flops {
            let board: [u8; 3] = Rng(seed * 1000 + f as u64).cards();
            let path: Vec<String> = vec!["r100".into(), "c".into(), tree::board_step(&board)];
            sim.seed_street(&path).expect("flop pass");
            let v = sim.simulate(&mut rng, &path, hands / flops).expect("simulate");
            // Hero's profit counts from the start of the hand; add back what it had in at the flop.
            let node = tree::node_at(&sim.spot, &path).expect("node");
            let in_pot = sim.spot.stack_bb - node.stacks[hero.index()];
            all.extend(v.into_iter().map(|p| p + in_pot));
        }
        let (m, se) = mean_se(&all);
        println!("{name:8} {:+8.1} +- {:5.1} bb/100 ({} hands, {} passes)  [{:.0} s]", m * 100.0, se * 100.0, all.len(), sim.passes, t0.elapsed().as_secs_f64());
    }
}
