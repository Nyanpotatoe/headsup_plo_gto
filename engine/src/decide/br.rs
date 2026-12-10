//! Vectorised best response over the bet tree (SPEC_D section 3, 4 and 5).
//!
//! One recursion walks the street of the queried node (`br_val`): hero nodes take the per-hand
//! maximum of their children, opponent nodes weight the children by the model's probabilities,
//! leaves are valued with the sweeps. Everything below the queried street is a lookahead that is
//! solved depth first inside the leaf and never stored. `opp_val` is the mirror (SPEC_D 3.5) that
//! values the opponent's hands against hero's chosen strategy.
use super::{realization::Realization, tree, *};
use crate::{
    canon::{hand_index, Classes, CLASSES, HANDS},
    eval::Evaluator,
    pairtable::card_mask,
    sweep::{self, Sweeper},
    Tally,
};
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Clone, Debug)]
pub struct Sampling {
    /// Rivers sampled when a river is dealt inside a pass (turn root and flop lookahead); 48 = all.
    pub rivers: usize,
    /// Rivers sampled per turn card for equity leaves at the end of a flop street (SPEC_D 3.6).
    pub leaf_rivers_per_turn: usize,
    /// Lookahead streets use the reduced tree (bets 66% and pot, at most one pot raise) instead of
    /// the app tree (SPEC_D 3.6); the queried street always uses the app tree.
    pub reduced_lookahead: bool,
    /// Subtrees whose opponent reach mass is below this share of the root mass are valued 0.
    pub prune_mass: f64,
    pub seed: u64,
}

impl Sampling {
    /// The chosen plan of SPEC_D 3.6 for a queried street: river exact; turn all 48 rivers with the
    /// reduced river tree; flop 2 rivers per turn card for the equity leaves with 0.5% pruning;
    /// preflop unused.
    pub fn plan(street: Street, seed: u64) -> Sampling {
        let (leaf, prune) = match street {
            Street::Flop => (2, 0.005),
            _ => (0, 0.0),
        };
        Sampling { rivers: 48, leaf_rivers_per_turn: leaf, reduced_lookahead: true, prune_mass: prune, seed }
    }
}

#[derive(Clone, Debug)]
pub struct BrConfig {
    pub exploiting: Seat,
    pub threads: usize,
    pub sampling: Sampling,
    pub want_equity: bool,
    pub want_opponent_evs: bool,
    /// The opponent's archetype, for the realization factors (SPEC_D 4.2).
    pub archetype: Archetype,
}

/// Result for one node: live hands only, all arrays in hand-index order (SPEC_D 5.1).
#[derive(Clone, Debug)]
pub struct NodeResult {
    pub path: Vec<String>,
    pub actions: Vec<String>,          // action ids in tree order
    pub acting: Seat,
    pub hands: Vec<u32>,
    pub reach: Vec<f32>,
    pub freqs: Vec<f32>,               // hands.len() * actions.len(), hand-major
    pub evs: Vec<f32>,                 // same layout, bb; NaN until pass 2 at opponent nodes
    pub equity: Vec<f32>,              // NaN when not requested
    pub other_hands: Vec<u32>,
    pub other_reach: Vec<f32>,
    pub summary_ev: f64,
    pub total_combos: f64,
    pub se_root: f64,
    pub quality: u8,                   // 0 exact, 1 sampled lookahead, 2 depth-limited
}

// ---------------------------------------------------------------------------------------------
// Shared tables

fn evaluator() -> &'static Evaluator {
    static E: OnceLock<Evaluator> = OnceLock::new();
    E.get_or_init(Evaluator::new)
}

fn hand_cards() -> &'static [[u8; 4]] {
    static C: OnceLock<Vec<[u8; 4]>> = OnceLock::new();
    C.get_or_init(|| {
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
        cards
    })
}

fn ones() -> &'static [f32] {
    static O: OnceLock<Vec<f32>> = OnceLock::new();
    O.get_or_init(|| vec![1.0; HANDS])
}

fn empty_ranking() -> &'static PreflopRanking {
    static R: OnceLock<PreflopRanking> = OnceLock::new();
    R.get_or_init(|| PreflopRanking { lo: vec![], hi: vec![] })
}

// ---------------------------------------------------------------------------------------------
// Preflop leaf equity from the layer A table (SPEC_D 4.1)

pub const KNOTS: [f64; 8] = [0.0, 0.05, 0.10, 0.20, 0.35, 0.50, 0.75, 1.0];
const CELLS: usize = 1000;

/// Everything the preflop pass needs from layer A: the ranking of the opponent's range and the
/// per-class equity density against the top share `x`, tabulated at the centres of 1,000 cells.
pub struct PreflopData {
    pub ranking: PreflopRanking,
    class_of_hand: Vec<u16>,
    cell_of_hand: Vec<u16>,
    cell_hands: Vec<f64>,
    /// `f[class * CELLS + cell]`: equity of the class against the hands at that ranking position.
    f: Vec<f32>,
}

/// Fritsch-Carlson slopes (monotone cubic).
fn pchip_slopes(x: &[f64; 8], y: &[f64; 8]) -> [f64; 8] {
    let h: [f64; 7] = std::array::from_fn(|i| x[i + 1] - x[i]);
    let s: [f64; 7] = std::array::from_fn(|i| (y[i + 1] - y[i]) / h[i]);
    let mut d = [0.0; 8];
    for i in 1..7 {
        if s[i - 1] * s[i] > 0.0 {
            let (w1, w2) = (2.0 * h[i] + h[i - 1], h[i] + 2.0 * h[i - 1]);
            d[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]);
        }
    }
    let edge = |h0: f64, h1: f64, s0: f64, s1: f64| {
        let e = ((2.0 * h0 + h1) * s0 - h0 * s1) / (h0 + h1);
        if e * s0 <= 0.0 {
            0.0
        } else if s0 * s1 <= 0.0 && e.abs() > 3.0 * s0.abs() {
            3.0 * s0
        } else {
            e
        }
    };
    d[0] = edge(h[0], h[1], s[0], s[1]);
    d[7] = edge(h[6], h[5], s[6], s[5]);
    d
}

/// Derivative of the cubic Hermite interpolant at `t`.
fn pchip_derivative(x: &[f64; 8], y: &[f64; 8], d: &[f64; 8], t: f64) -> f64 {
    let k = (0..7).find(|&k| t <= x[k + 1]).unwrap_or(6);
    let h = x[k + 1] - x[k];
    let s = (t - x[k]) / h;
    ((6.0 * s * s - 6.0 * s) * y[k] + (3.0 * s * s - 4.0 * s + 1.0) * h * d[k] + (6.0 * s - 6.0 * s * s) * y[k + 1] + (3.0 * s * s - 2.0 * s) * h * d[k + 1]) / h
}

/// Ranking by `eq_random` (best first, ties by class id): cumulative share interval per hand, as
/// `Engine::top_range` orders its hands.
pub fn ranking_from_eq(eq_random: &[f64], classes: &Classes) -> PreflopRanking {
    let mut order: Vec<usize> = (0..CLASSES).collect();
    order.sort_by(|&a, &b| eq_random[b].total_cmp(&eq_random[a]).then(a.cmp(&b)));
    let (mut lo_c, mut hi_c) = (vec![0f32; CLASSES], vec![0f32; CLASSES]);
    let mut cum = 0.0;
    for c in order {
        lo_c[c] = (cum / HANDS as f64) as f32;
        cum += f64::from(classes.list[c].multiplicity);
        hi_c[c] = (cum / HANDS as f64) as f32;
    }
    PreflopRanking {
        lo: classes.of_hand.iter().map(|&c| lo_c[c as usize]).collect(),
        hi: classes.of_hand.iter().map(|&c| hi_c[c as usize]).collect(),
    }
}

impl PreflopData {
    /// `tiers[class]` = equity against the top 5, 10, 20, 35, 50 and 75 percent; `eq_random[class]`
    /// against everything.
    pub fn new(ranking: PreflopRanking, eq_random: &[f64], tiers: &[[f64; 6]], classes: &Classes) -> PreflopData {
        let cell_of_hand: Vec<u16> = (0..HANDS)
            .map(|h| (((f64::from(ranking.lo[h]) + f64::from(ranking.hi[h])) / 2.0 * CELLS as f64) as usize).min(CELLS - 1) as u16)
            .collect();
        let mut cell_hands = vec![0.0; CELLS];
        cell_of_hand.iter().for_each(|&c| cell_hands[c as usize] += 1.0);
        let mut f = vec![0f32; CLASSES * CELLS];
        for (c, row) in f.chunks_mut(CELLS).enumerate() {
            let eq: [f64; 8] = [0.0, tiers[c][0], tiers[c][1], tiers[c][2], tiers[c][3], tiers[c][4], tiers[c][5], eq_random[c]];
            let y: [f64; 8] = std::array::from_fn(|i| KNOTS[i] * eq[i]);
            let d = pchip_slopes(&KNOTS, &y);
            for (cell, v) in row.iter_mut().enumerate() {
                *v = pchip_derivative(&KNOTS, &y, &d, (cell as f64 + 0.5) / CELLS as f64).clamp(0.0, 1.0) as f32;
            }
        }
        PreflopData { ranking, class_of_hand: classes.of_hand.clone(), cell_of_hand, cell_hands, f }
    }

    /// Equity of every class against the opponent reach `other`, binned by ranking position.
    pub fn class_equity(&self, other: &[f32]) -> Vec<f32> {
        let mut w = vec![0.0f64; CELLS];
        for (h, &r) in other.iter().enumerate() {
            if r > 0.0 {
                w[self.cell_of_hand[h] as usize] += f64::from(r);
            }
        }
        let w: Vec<f64> = w.iter().zip(&self.cell_hands).map(|(a, n)| if *n > 0.0 { a / n } else { 0.0 }).collect();
        let total: f64 = w.iter().sum();
        if total <= 0.0 {
            return vec![0.5; CLASSES];
        }
        self.f
            .chunks(CELLS)
            .map(|row| (row.iter().zip(&w).map(|(&f, &w)| f64::from(f) * w).sum::<f64>() / total) as f32)
            .collect()
    }
}

static PREFLOP: OnceLock<PreflopData> = OnceLock::new();

/// Installs the layer A data once per process (the engine does it at load). False if already set.
pub fn install_preflop(data: PreflopData) -> bool {
    PREFLOP.set(data).is_ok()
}

// ---------------------------------------------------------------------------------------------
// Weights

fn mass(r: &[f32]) -> f64 {
    r.iter().map(|&x| f64::from(x)).sum()
}

fn mask_card(reach: &[f32], c: u8) -> Vec<f32> {
    reach.iter().zip(hand_cards()).map(|(&w, cs)| if cs.contains(&c) { 0.0 } else { w }).collect()
}

fn mask_board(reach: &mut [f32], board: &[u8]) {
    let m = card_mask(board);
    for (w, cs) in reach.iter_mut().zip(hand_cards()) {
        if card_mask(cs) & m != 0 {
            *w = 0.0;
        }
    }
}

/// Weight of `reach` compatible with each hand (inclusion-exclusion as in the sweep); 0 for hands
/// that touch the board.
fn live_weights(reach: &[f32], board: &[u8]) -> Vec<f64> {
    let cards = hand_cards();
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
            let cs = cards[h];
            total += w;
            let (p, t) = slots(cs);
            cs.iter().for_each(|&c| card[c as usize] += w);
            p.iter().for_each(|&s| pair[s] += w);
            t.iter().for_each(|&s| triple[s] += w);
        }
    }
    let m = card_mask(board);
    (0..HANDS)
        .map(|h| {
            let cs = cards[h];
            if card_mask(&cs) & m != 0 {
                return 0.0;
            }
            let (p, t) = slots(cs);
            total - cs.iter().map(|&c| card[c as usize]).sum::<f64>() + p.iter().map(|&s| pair[s]).sum::<f64>() - t.iter().map(|&s| triple[s]).sum::<f64>() + f64::from(reach[h])
        })
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Workers and ordered parallelism

struct Worker {
    sweeper: Sweeper,
    tallies: Vec<Tally>,
    nb: bucket::NodeBuckets,
    board: Option<(Vec<u8>, bucket::BoardBuckets)>,
    /// Inside a parallel task: nested parallel loops run sequentially.
    nested: bool,
}

impl Worker {
    fn new(nested: bool) -> Worker {
        Worker { sweeper: Sweeper::new(), tallies: vec![Tally::default(); HANDS], nb: bucket::NodeBuckets { strength_pct: vec![], draw: vec![] }, board: None, nested }
    }
}

#[derive(Default)]
struct RecNode {
    path: Vec<String>,
    acting: Option<Seat>,
    actions: Vec<String>,
    opp_reach: Vec<f32>,
    parent: Option<(usize, usize)>,
    /// A * HANDS: hero node: cfv / live; opponent node: unused.
    evs: Vec<f32>,
    /// A * HANDS: hero's choice (pure, ties split) or the opponent's probabilities.
    freq: Vec<f32>,
}

#[derive(Default)]
struct Out {
    /// Pre-order choice masks of the hero nodes of a lookahead street (bit a = action a is a best response).
    tape: Option<Vec<Vec<u8>>>,
    rec: Option<Vec<RecNode>>,
}

struct Tape<'a> {
    masks: &'a [Vec<u8>],
    cursor: usize,
}

/// Pass 2 inputs: the pass 1 results of the queried street, by path.
struct Pass2<'a> {
    results: &'a [NodeResult],
    by_path: HashMap<&'a [String], usize>,
    /// Dense `A * HANDS` opponent EVs per queried-street opponent node, keyed by result index.
    evs: Vec<(usize, Vec<f32>)>,
    tape: Option<Tape<'a>>,
}

/// Leaves of the queried river street, collected on a dry walk and valued in parallel before the real walk.
enum LeafBuf {
    Off,
    Collect(Vec<(NodeState, Vec<f32>)>),
    Use(std::collections::VecDeque<Vec<f64>>),
}

struct Cx<'a> {
    spot: &'a SpotConfig,
    leaf: Mutex<LeafBuf>,
    look: SpotConfig,
    model: &'a dyn OpponentModel,
    fixed: Option<&'a dyn HeroPolicy>,
    real: &'a Realization,
    cfg: &'a BrConfig,
    hero: Seat,
    opp: Seat,
    query: Street,
    use_buckets: bool,
    ranking: &'a PreflopRanking,
    pre: Option<&'static PreflopData>,
    cancel: &'a AtomicBool,
    progress: &'a (dyn Fn(f32) + Sync),
    done: AtomicUsize,
    total: usize,
    lanes: usize,
    prune_floor: f64,
    pin: Option<usize>,
}

fn rank(s: Street) -> u8 {
    s as u8
}

fn reduced(spot: &SpotConfig) -> SpotConfig {
    let mut s = spot.clone();
    s.sizing.postflop_bet_fracs = vec![0.66, 1.0];
    s.sizing.postflop_raise_fracs = vec![1.0];
    s.sizing.max_postflop_raises = 1;
    s
}

/// `n` of `total` indices, evenly spaced from an offset.
fn pick(total: usize, n: usize, offset: usize) -> Vec<usize> {
    let n = n.min(total).max(1);
    (0..n).map(|j| (offset + j * total / n) % total).collect()
}

const RUN_CHUNK: usize = 12;

impl<'a> Cx<'a> {
    fn check(&self) -> Result<(), String> {
        if self.cancel.load(Relaxed) {
            Err("cancelled".into())
        } else {
            Ok(())
        }
    }

    fn tick(&self, n: usize) {
        let d = self.done.fetch_add(n, Relaxed) + n;
        (self.progress)(if self.total == 0 { 1.0 } else { (d as f32 / self.total as f32).min(1.0) });
    }

    fn spot_for(&self, street: Street) -> &SpotConfig {
        if self.cfg.sampling.reduced_lookahead && rank(street) > rank(self.query) {
            &self.look
        } else {
            self.spot
        }
    }

    fn inv(&self, node: &NodeState, s: Seat) -> f64 {
        self.spot.stack_bb - node.stacks[s.index()]
    }

    fn expand_to(&self, v: Vec<f64>, lanes: usize) -> Vec<f64> {
        if lanes == 1 {
            return v;
        }
        let mut out = Vec::with_capacity(v.len() * lanes);
        for _ in 0..lanes {
            out.extend_from_slice(&v);
        }
        out
    }

    /// Runs `n` tasks, folding their results in task order, so the sum is the same for any thread count.
    fn par_ordered<T: Send>(
        &self,
        n: usize,
        w: &mut Worker,
        f: &(dyn Fn(usize, &mut Worker) -> Result<T, String> + Sync),
        fold: &mut (dyn FnMut(usize, T) + Send),
    ) -> Result<(), String> {
        let threads = if w.nested { 1 } else { self.cfg.threads.max(1).min(n) };
        if threads <= 1 {
            for t in 0..n {
                self.check()?;
                let v = f(t, w)?;
                fold(t, v);
                self.tick(1);
            }
            return Ok(());
        }
        struct St<'f, T> {
            next_fold: usize,
            slots: Vec<Option<T>>,
            fold: &'f mut (dyn FnMut(usize, T) + Send),
        }
        let state = Mutex::new(St { next_fold: 0, slots: (0..n).map(|_| None).collect(), fold });
        let next = AtomicUsize::new(0);
        let failed: Mutex<Option<String>> = Mutex::new(None);
        std::thread::scope(|s| {
            for _ in 0..threads {
                s.spawn(|| {
                    let mut wk = Worker::new(true);
                    loop {
                        if failed.lock().expect("lock").is_some() {
                            break;
                        }
                        let t = next.fetch_add(1, Relaxed);
                        if t >= n {
                            break;
                        }
                        match self.check().and_then(|()| f(t, &mut wk)) {
                            Ok(v) => {
                                let mut st = state.lock().expect("lock");
                                st.slots[t] = Some(v);
                                while st.next_fold < n && st.slots[st.next_fold].is_some() {
                                    let i = st.next_fold;
                                    let v = st.slots[i].take().expect("slot");
                                    (st.fold)(i, v);
                                    st.next_fold += 1;
                                }
                                drop(st);
                                self.tick(1);
                            }
                            Err(e) => {
                                *failed.lock().expect("lock") = Some(e);
                                break;
                            }
                        }
                    }
                });
            }
        });
        match failed.into_inner().expect("lock") {
            Some(e) => Err(e),
            None => Ok(()),
        }
    }

    /// Dry walk / replay of the leaves of a river street so they can be valued in parallel.
    fn leaf_hook(&self, node: &NodeState, other: &[f32]) -> Option<Vec<f64>> {
        if node.street != self.query {
            return None;
        }
        match &mut *self.leaf.lock().expect("lock") {
            LeafBuf::Off => None,
            LeafBuf::Collect(v) => {
                v.push((node.clone(), other.to_vec()));
                Some(vec![0.0; HANDS])
            }
            LeafBuf::Use(q) => q.pop_front(),
        }
    }

    /// Runs `walk` once to collect the leaves, values them in parallel as seat `q`, and leaves the
    /// values in place for the next walk. Only for a queried river, where nothing below the street parallelises.
    fn prefetch(&self, q: Seat, w: &mut Worker, walk: &mut dyn FnMut(&mut Worker) -> Result<(), String>) -> Result<(), String> {
        if self.query != Street::River || w.nested || self.fixed.is_some() {
            return Ok(());
        }
        *self.leaf.lock().expect("lock") = LeafBuf::Collect(vec![]);
        let dry = walk(w);
        let LeafBuf::Collect(leaves) = std::mem::replace(&mut *self.leaf.lock().expect("lock"), LeafBuf::Off) else { unreachable!("collect mode") };
        dry?;
        let mut vals: Vec<Vec<f64>> = vec![vec![]; leaves.len()];
        self.par_ordered(
            leaves.len(),
            w,
            &|t, wk| {
                let (node, other) = &leaves[t];
                Ok(self.terminal_value(node, node.terminal.as_ref().expect("leaf"), q, other, wk))
            },
            &mut |t, v: Vec<f64>| vals[t] = v,
        )?;
        *self.leaf.lock().expect("lock") = LeafBuf::Use(vals.into());
        Ok(())
    }

    // ----- policies ------------------------------------------------------------------------

    fn view<'n>(&self, node: &'n NodeState) -> NodeView<'n> {
        let me = node.to_act.expect("acting node");
        let start = node.path.iter().rposition(|s| tree::is_board_step(s)).map_or(0, |i| i + 1);
        let steps = &node.path[start..];
        let first = if node.street == Street::Preflop { Seat::Sb } else { Seat::Bb };
        let checked = steps.iter().enumerate().any(|(i, s)| s == "x" && ((i % 2 == 0) == (me == first)));
        let aggressive = steps.iter().filter(|s| s.as_str() == "allin" || (s.len() > 1 && (s.starts_with('b') || s.starts_with('r')) && s[1..].bytes().all(|c| c.is_ascii_digit()))).count();
        NodeView {
            street: node.street,
            board: &node.board,
            actor: me,
            pot: node.pot,
            to_call: (node.committed[me.other().index()] - node.committed[me.index()]).max(0.0),
            stack_behind: node.stacks[me.index()],
            opp_stack_behind: node.stacks[me.other().index()],
            raises_this_street: aggressive as u32,
            limped: node.street == Street::Preflop && node.path.first().is_some_and(|s| s == "c"),
            actor_checked_this_street: checked,
            actions: &node.actions,
        }
    }

    /// `p(a | h)` laid out `a * HANDS + h`, for the model (opponent) or the fixed hero policy.
    fn actor_policy(&self, node: &NodeState, reach: &[f32], w: &mut Worker, hero: bool) -> Vec<f32> {
        let mut out = vec![0f32; node.actions.len() * HANDS];
        let buckets = if self.use_buckets && node.street != Street::Preflop {
            if w.board.as_ref().map(|(b, _)| b.as_slice()) != Some(node.board.as_slice()) {
                w.board = Some((node.board.clone(), bucket::BoardBuckets::new(evaluator(), &node.board)));
            }
            if w.nb.strength_pct.len() != HANDS {
                w.nb = bucket::NodeBuckets { strength_pct: vec![0.0; HANDS], draw: vec![0.0; HANDS] };
            }
            w.board.as_ref().expect("cache").1.percentiles(reach, &mut w.nb);
            Some(&w.nb)
        } else {
            None
        };
        let ctx = PolicyCtx { view: self.view(node), reach, buckets, ranking: self.ranking };
        match (hero, self.fixed) {
            (true, Some(f)) => f.policy(&ctx, &mut out),
            _ => self.model.policy(&ctx, &mut out),
        }
        out
    }

    // ----- leaves --------------------------------------------------------------------------

    /// Value, for each hand of seat `q`, of a terminal node against weights `other` on the other seat.
    fn terminal_value(&self, node: &NodeState, t: &Terminal, q: Seat, other: &[f32], w: &mut Worker) -> Vec<f64> {
        let (inv_q, inv_o) = (self.inv(node, q), self.inv(node, q.other()));
        match t {
            Terminal::Fold { winner } => {
                let chips = if *winner == q { inv_o } else { -inv_q };
                live_weights(other, &node.board).iter().map(|l| chips * l).collect()
            }
            Terminal::Showdown => {
                let board: [u8; 5] = node.board[..5].try_into().expect("river board");
                w.sweeper.river(evaluator(), board, ones(), other, &mut w.tallies);
                let pot = node.pot;
                w.tallies.iter().map(|t| pot * (t.below + 0.5 * t.tied) - inv_q * t.total).collect()
            }
        }
    }

    /// Equity leaf of a closed street: flop (sampled run-outs) or preflop (layer A table).
    fn equity_leaf(&self, node: &NodeState, q: Seat, other: &[f32], w: &mut Worker, lanes: usize) -> Result<Vec<f64>, String> {
        let all_in = node.stacks[0] <= 0.0 || node.stacks[1] <= 0.0;
        let pot = node.pot;
        let inv = self.inv(node, q);
        let spr = node.stacks[0].min(node.stacks[1]) / pot;
        let leaf_street = if node.board.is_empty() { Street::Flop } else { Street::Turn };
        let live = live_weights(other, &node.board);
        let value = |h: usize, eq: f64| {
            let r = if all_in { 1.0 } else { f64::from(self.real.factor(leaf_street, h, q, spr, self.cfg.archetype)) };
            // Uncapped (decided with the user): against an exploitable opponent a hand can win more than the pot.
            live[h] * (pot * r * eq - inv)
        };
        if node.board.is_empty() {
            let pre = self.pre.ok_or("preflop data is not installed (br::install_preflop)")?;
            let by_class = pre.class_equity(other);
            let v: Vec<f64> = (0..HANDS).map(|h| value(h, f64::from(by_class[pre.class_of_hand[h] as usize]))).collect();
            return Ok(self.expand_to(v, lanes));
        }
        // Flop: ordered (turn, river) pairs, `k` rivers per turn card; lanes 1 and 2 hold the even and odd picks.
        let board = node.board.clone();
        let deck: Vec<u8> = (0..52u8).filter(|c| !board.contains(c)).collect();
        let k = self.cfg.sampling.leaf_rivers_per_turn.max(1);
        let offset = (self.cfg.sampling.seed as usize) % (48 / k.min(48));
        let mut runs: [Vec<[u8; 2]>; 2] = [vec![], vec![]];
        for (ti, &t) in deck.iter().enumerate() {
            let rivers: Vec<u8> = deck.iter().copied().filter(|&c| c != t).collect();
            for (j, i) in pick(rivers.len(), k, offset + ti).into_iter().enumerate() {
                runs[j % 2].push([t, rivers[i]]);
            }
        }
        let chunks: Vec<(usize, &[[u8; 2]])> = (0..2).flat_map(|l| runs[l].chunks(RUN_CHUNK).map(move |c| (l, c))).collect::<Vec<_>>();
        let mut sums = [vec![(0.0f64, 0.0f64); HANDS], vec![(0.0f64, 0.0f64); HANDS]];
        self.par_ordered(
            chunks.len(),
            w,
            &|t, _w| Ok(sweep::sweep_runouts(evaluator(), &board, chunks[t].1, ones(), other, 1)),
            &mut |t, part: Vec<(f64, f64)>| {
                for (s, p) in sums[chunks[t].0].iter_mut().zip(part) {
                    s.0 += p.0;
                    s.1 += p.1;
                }
            },
        )?;
        let pooled = |sel: &dyn Fn(usize) -> (f64, f64)| -> Vec<f64> {
            (0..HANDS)
                .map(|h| {
                    let (won, tot) = sel(h);
                    value(h, if tot > 0.0 { won / tot } else { 0.0 })
                })
                .collect()
        };
        let mut v = pooled(&|h| (sums[0][h].0 + sums[1][h].0, sums[0][h].1 + sums[1][h].1));
        if lanes == 3 && !runs[1].is_empty() {
            v.extend(pooled(&|h| sums[0][h]));
            v.extend(pooled(&|h| sums[1][h]));
        } else {
            v = self.expand_to(v, lanes);
        }
        Ok(v)
    }

    /// Number of parallel tasks a closed-street node of the queried street costs (for progress).
    fn leaf_tasks(&self, node: &NodeState) -> usize {
        match node.board.len() {
            4 => self.cfg.sampling.rivers.clamp(1, 48),
            3 => {
                let k = self.cfg.sampling.leaf_rivers_per_turn.clamp(1, 48);
                (49 * (k - k / 2)).div_ceil(RUN_CHUNK) + (49 * (k / 2)).div_ceil(RUN_CHUNK)
            }
            _ => 0,
        }
    }

    fn count_tasks(&self, node: &NodeState) -> usize {
        if node.terminal.is_some() {
            return 0;
        }
        if node.awaiting_board {
            return self.leaf_tasks(node);
        }
        node.actions.iter().filter_map(|a| tree::apply_step(self.spot_for(node.street), node, &a.id).ok()).map(|c| self.count_tasks(&c)).sum()
    }

    // ----- hero best response (pass 1) -----------------------------------------------------

    /// The river cards dealt at a turn chance node and the factor that turns their sum into an expectation.
    fn river_cards(&self, node: &NodeState) -> (Vec<u8>, f64) {
        let deck: Vec<u8> = (0..52u8).filter(|c| !node.board.contains(c)).collect();
        let n = self.cfg.sampling.rivers.clamp(1, 48);
        let cards: Vec<u8> = pick(deck.len(), n, (self.cfg.sampling.seed as usize) % (48 / n)).into_iter().map(|i| deck[i]).collect();
        let scale = (48.0 / cards.len() as f64) / 40.0;
        (cards, scale)
    }

    fn chance_br(&self, node: &NodeState, opp: &[f32], w: &mut Worker) -> Result<Vec<f64>, String> {
        if node.board.len() != 4 {
            return self.equity_leaf(node, self.hero, opp, w, self.lanes);
        }
        let (cards, scale) = self.river_cards(node);
        let mut acc = vec![0.0f64; HANDS];
        let look = self.spot_for(Street::River);
        self.par_ordered(
            cards.len(),
            w,
            &|t, w| {
                let child = tree::apply_step(look, node, &tree::board_step(&[cards[t]]))?;
                let mut out = Out::default();
                self.br_val(&child, &mask_card(opp, cards[t]), &[], w, &mut out, None)
            },
            &mut |_, v: Vec<f64>| acc.iter_mut().zip(&v).for_each(|(a, b)| *a += scale * b),
        )?;
        Ok(acc)
    }

    fn br_val(&self, node: &NodeState, opp: &[f32], hr: &[f32], w: &mut Worker, out: &mut Out, parent: Option<(usize, usize)>) -> Result<Vec<f64>, String> {
        self.check()?;
        if let Some(t) = &node.terminal {
            let v = self.leaf_hook(node, opp).unwrap_or_else(|| self.terminal_value(node, t, self.hero, opp, w));
            return Ok(self.expand_to(v, self.lanes));
        }
        if node.awaiting_board {
            return self.chance_br(node, opp, w);
        }
        let me = node.to_act.expect("acting node");
        let is_hero = me == self.hero;
        let a_n = node.actions.len();
        let queried = node.street == self.query;
        let spot = self.spot_for(node.street);
        let recording = queried && out.rec.is_some();
        let idx = if recording {
            let rec = out.rec.as_mut().expect("rec");
            rec.push(RecNode { path: node.path.clone(), acting: Some(me), actions: node.actions.iter().map(|a| a.id.clone()).collect(), opp_reach: opp.to_vec(), parent, ..RecNode::default() });
            rec.len() - 1
        } else {
            usize::MAX
        };
        let tape_slot = if is_hero && !queried && out.tape.is_some() && self.fixed.is_none() {
            let t = out.tape.as_mut().expect("tape");
            t.push(vec![]);
            t.len() - 1
        } else {
            usize::MAX
        };
        let probs = if !is_hero || self.fixed.is_some() { Some(self.actor_policy(node, if is_hero { hr } else { opp }, w, is_hero)) } else { None };
        let live = (recording && is_hero).then(|| live_weights(opp, &node.board));
        let len = HANDS * self.lanes;
        let mut acc = vec![if is_hero && probs.is_none() { f64::NEG_INFINITY } else { 0.0 }; len];
        let mut mask = vec![0u8; HANDS];
        let mut evs = if recording && is_hero { vec![0f32; a_n * HANDS] } else { vec![] };
        for (ai, act) in node.actions.iter().enumerate() {
            let child = tree::apply_step(spot, node, &act.id)?;
            // Child weights: a side's reach shrinks by its own action probabilities.
            let (c_opp, c_hr): (Cow<[f32]>, Cow<[f32]>) = match (&probs, is_hero) {
                (Some(p), false) => (Cow::Owned(scaled(opp, p, ai)), Cow::Borrowed(hr)),
                (Some(p), true) => (Cow::Borrowed(opp), Cow::Owned(scaled(hr, p, ai))),
                (None, _) => (Cow::Borrowed(opp), Cow::Borrowed(&[][..])),
            };
            if self.prune_floor > 0.0 && !is_hero && mass(&c_opp) < self.prune_floor {
                self.tick(self.count_tasks(&child));
                continue;
            }
            let v = self.br_val(&child, &c_opp, &c_hr, w, out, if recording { Some((idx, ai)) } else { None })?;
            if let Some(p) = &probs {
                for lane in 0..self.lanes {
                    let off = lane * HANDS;
                    for h in 0..HANDS {
                        acc[off + h] += if is_hero { f64::from(p[ai * HANDS + h]) * v[off + h] } else { v[off + h] };
                    }
                }
            } else {
                for h in 0..len {
                    // Choice mask on lane 0, running best on every lane.
                    if h < HANDS {
                        let tol = live.as_ref().map_or(1e-9 * (1.0 + acc[h].abs().min(1e12)), |l| 1e-6 * l[h]);
                        if v[h] > acc[h] + tol {
                            mask[h] = 1 << ai;
                        } else if v[h] >= acc[h] - tol {
                            mask[h] |= 1 << ai;
                        }
                    }
                    if v[h] > acc[h] {
                        acc[h] = v[h];
                    }
                }
            }
            if let Some(l) = &live {
                for h in 0..HANDS {
                    evs[ai * HANDS + h] = if l[h] > 0.0 { (v[h] / l[h]) as f32 } else { f32::NAN };
                }
            }
        }
        if tape_slot != usize::MAX {
            out.tape.as_mut().expect("tape")[tape_slot] = mask.clone();
        }
        if recording {
            let freq = match &probs {
                Some(p) => p.clone(),
                None => mask_to_freq(&mask, a_n),
            };
            let rec = &mut out.rec.as_mut().expect("rec")[idx];
            rec.freq = freq;
            rec.evs = evs;
        }
        Ok(acc)
    }

    // ----- opponent values (pass 2) --------------------------------------------------------

    fn chance_opp(&self, node: &NodeState, opp: &[f32], rho: &[f32], w: &mut Worker) -> Result<Vec<f64>, String> {
        if node.board.len() != 4 {
            return self.equity_leaf(node, self.opp, rho, w, 1);
        }
        let (cards, scale) = self.river_cards(node);
        let mut acc = vec![0.0f64; HANDS];
        let look = self.spot_for(Street::River);
        self.par_ordered(
            cards.len(),
            w,
            &|t, w| {
                let child = tree::apply_step(look, node, &tree::board_step(&[cards[t]]))?;
                let (o, r) = (mask_card(opp, cards[t]), mask_card(rho, cards[t]));
                // Hero's choices on this river depend on the card: re-solve it, then value the opponent.
                let mut out = Out { tape: Some(vec![]), rec: None };
                self.br_val(&child, &o, &[], w, &mut out, None)?;
                let tape = out.tape.take().expect("tape");
                let mut sub = Pass2 { results: &[], by_path: HashMap::new(), evs: vec![], tape: Some(Tape { masks: &tape, cursor: 0 }) };
                self.opp_val(&child, &o, &r, w, &mut sub)
            },
            &mut |_, v: Vec<f64>| acc.iter_mut().zip(&v).for_each(|(a, b)| *a += scale * b),
        )?;
        Ok(acc)
    }

    /// Opponent value per hand against hero's reach `rho` (not normalised), see SPEC_D 3.5.
    fn opp_val(&self, node: &NodeState, opp: &[f32], rho: &[f32], w: &mut Worker, p2: &mut Pass2) -> Result<Vec<f64>, String> {
        self.check()?;
        if let Some(t) = &node.terminal {
            return Ok(self.leaf_hook(node, rho).unwrap_or_else(|| self.terminal_value(node, t, self.opp, rho, w)));
        }
        if node.awaiting_board {
            return self.chance_opp(node, opp, rho, w);
        }
        let me = node.to_act.expect("acting node");
        let is_hero = me == self.hero;
        let a_n = node.actions.len();
        let queried = node.street == self.query;
        let spot = self.spot_for(node.street);
        // Hero's choice per hand and action, from the stored results or the lookahead tape.
        let hero_freq: Option<Vec<f32>> = if !is_hero {
            None
        } else if queried {
            match p2.by_path.get(node.path.as_slice()) {
                Some(&i) => {
                    let r = &p2.results[i];
                    let mut f = vec![0f32; a_n * HANDS];
                    for (k, &h) in r.hands.iter().enumerate() {
                        for a in 0..a_n {
                            f[a * HANDS + h as usize] = r.freqs[k * a_n + a];
                        }
                    }
                    Some(f)
                }
                None => {
                    self.tick(self.count_tasks(node)); // pruned subtree
                    return Ok(vec![0.0; HANDS]);
                }
            }
        } else {
            let tape = p2.tape.as_mut().ok_or("hero choices missing below the queried street")?;
            let f = mask_to_freq(&tape.masks[tape.cursor], a_n);
            tape.cursor += 1;
            Some(f)
        };
        let probs = (!is_hero).then(|| self.actor_policy(node, opp, w, false));
        let live = (queried && !is_hero && p2.tape.is_none()).then(|| live_weights(rho, &node.board));
        let mut acc = vec![0.0f64; HANDS];
        let mut evs = if live.is_some() { vec![0f32; a_n * HANDS] } else { vec![] };
        for (ai, act) in node.actions.iter().enumerate() {
            let child = tree::apply_step(spot, node, &act.id)?;
            let (c_opp, c_rho): (Cow<[f32]>, Cow<[f32]>) = match (&probs, &hero_freq) {
                (Some(p), _) => (Cow::Owned(scaled(opp, p, ai)), Cow::Borrowed(rho)),
                (None, Some(f)) => (Cow::Borrowed(opp), Cow::Owned(scaled(rho, f, ai))),
                _ => unreachable!("an acting node is hero's or the opponent's"),
            };
            if self.prune_floor > 0.0 && !is_hero && mass(&c_opp) < self.prune_floor {
                self.tick(self.count_tasks(&child));
                continue;
            }
            let v = self.opp_val(&child, &c_opp, &c_rho, w, p2)?;
            match &probs {
                Some(p) => (0..HANDS).for_each(|h| acc[h] += f64::from(p[ai * HANDS + h]) * v[h]),
                None => acc.iter_mut().zip(&v).for_each(|(a, b)| *a += b),
            }
            if let Some(l) = &live {
                for h in 0..HANDS {
                    evs[ai * HANDS + h] = if l[h] > 0.0 { (v[h] / l[h]) as f32 } else { f32::NAN };
                }
            }
        }
        if live.is_some() {
            if let Some(&i) = p2.by_path.get(node.path.as_slice()) {
                p2.evs.push((i, evs));
            }
        }
        Ok(acc)
    }
}

/// `r[h] * p[a * HANDS + h]` for the hands with reach.
fn scaled(r: &[f32], p: &[f32], a: usize) -> Vec<f32> {
    r.iter().zip(&p[a * HANDS..]).map(|(&r, &p)| if r > 0.0 { r * p } else { 0.0 }).collect()
}

/// Choice mask (bit a = action a is a best response) to frequencies: ties split evenly.
fn mask_to_freq(mask: &[u8], a_n: usize) -> Vec<f32> {
    let mut f = vec![0f32; a_n * HANDS];
    for h in 0..HANDS {
        let k = mask[h].count_ones().max(1) as f32;
        for a in 0..a_n {
            if mask[h] >> a & 1 == 1 {
                f[a * HANDS + h] = 1.0 / k;
            }
        }
    }
    f
}

// ---------------------------------------------------------------------------------------------
// Passes and outputs

/// Everything an internal pass returns (the public functions expose `results` only).
#[cfg_attr(not(test), allow(dead_code))] // the root vectors are read by the tests
pub(crate) struct Solved {
    pub results: Vec<NodeResult>,
    /// Hero's value at the entry node of the street, per hand (lane 0).
    pub root_cfv: Vec<f64>,
    /// The opponent's value at the entry node (pass 2), per hand.
    pub root_opp: Option<Vec<f64>>,
}

pub(crate) struct Opts {
    pub use_buckets: bool,
    /// Entry reaches (opponent, hero) instead of reading them from the parents' results.
    pub entry: Option<(Vec<f32>, Vec<f32>)>,
    /// Practice: this hand keeps its reach through every hero action (SPEC_D 0).
    pub pin: Option<usize>,
}

/// A turn pass over all 48 rivers counts as exact: the reduced river tree's error (0.22 bb per hand,
/// SPEC_D 3.6) is not marked, as decided with the user.
fn quality(street: Street, sampling: &Sampling) -> u8 {
    match street {
        Street::River => 0,
        Street::Turn if sampling.rivers >= 48 => 0,
        Street::Turn => 1,
        _ => 2,
    }
}

/// Hero's reach after taking an action: narrowed to the hands whose best response takes it. If no hand
/// does (a true deviation, like the SB limp) the range before the action carries forward. `pin` keeps its
/// reach either way (SPEC_D 0).
fn narrow(before: &[f32], freq: &[f32], pin: Option<usize>) -> Vec<f32> {
    let mut after: Vec<f32> = before.iter().zip(freq).map(|(&r, &f)| r * f).collect();
    if after.iter().all(|&r| r <= 0.0) {
        after = before.to_vec();
    }
    if let Some(p) = pin {
        after[p] = before[p];
    }
    after
}

fn finish_node(r: &mut NodeResult) {
    let n = r.hands.len();
    let a = r.actions.len();
    r.total_combos = r.reach.iter().map(|&x| f64::from(x)).sum();
    let mut sum = 0.0;
    for k in 0..n {
        let ev: f64 = (0..a).map(|i| f64::from(r.freqs[k * a + i]) * f64::from(r.evs[k * a + i])).sum();
        sum += f64::from(r.reach[k]) * ev;
    }
    r.summary_ev = if r.total_combos > 0.0 { sum / r.total_combos } else { f64::NAN };
}

/// The entry reaches (opponent, hero) of the street of `path`, from the last decision of the previous street.
#[allow(clippy::too_many_arguments)]
fn entry_reaches(
    spot: &SpotConfig,
    path: &[String],
    node: &NodeState,
    model: &dyn OpponentModel,
    real: &Realization,
    cfg: &BrConfig,
    parents: &dyn Fn(&[String]) -> Option<Arc<NodeResult>>,
    cancel: &AtomicBool,
    opts: &Opts,
) -> Result<(Vec<f32>, Vec<f32>), String> {
    let hero = cfg.exploiting;
    if node.street == Street::Preflop {
        return Ok((ones().to_vec(), ones().to_vec()));
    }
    let k = path.iter().rposition(|s| tree::is_board_step(s)).ok_or("postflop path without a board step")?;
    if k == 0 {
        return Err("path starts with a board step".into());
    }
    let prev = &path[..k - 1];
    let res: Arc<NodeResult> = match parents(prev) {
        Some(r) => r,
        None => {
            let sub = Opts { use_buckets: opts.use_buckets, entry: None, pin: None };
            let all = solve_impl(spot, prev, model, real, cfg, parents, cancel, &|_| {}, &sub)?.results;
            Arc::new(all.into_iter().find(|r| r.path == prev).ok_or("ancestor node missing from its pass")?)
        }
    };
    let ai = res.actions.iter().position(|a| *a == path[k - 1]).ok_or("closing action not in the ancestor node")?;
    let a_n = res.actions.len();
    let mut acting = vec![0f32; HANDS];
    for (j, &h) in res.hands.iter().enumerate() {
        acting[h as usize] = res.reach[j];
    }
    if res.acting == hero {
        let mut freq = vec![0f32; HANDS];
        for (j, &h) in res.hands.iter().enumerate() {
            freq[h as usize] = res.freqs[j * a_n + ai];
        }
        acting = narrow(&acting, &freq, opts.pin);
    } else {
        for (j, &h) in res.hands.iter().enumerate() {
            acting[h as usize] = res.reach[j] * res.freqs[j * a_n + ai];
        }
    }
    let mut other = vec![0f32; HANDS];
    for (j, &h) in res.other_hands.iter().enumerate() {
        other[h as usize] = res.other_reach[j];
    }
    let (mut opp, mut rho) = if res.acting == hero { (other, acting) } else { (acting, other) };
    if let Some(p) = opts.pin {
        rho[p] = 1.0; // the pinned hand keeps its reach through every hero action of the earlier streets
    }
    mask_board(&mut opp, &node.board);
    mask_board(&mut rho, &node.board);
    Ok((opp, rho))
}

fn entry_path(path: &[String]) -> Vec<String> {
    path.iter().rposition(|s| tree::is_board_step(s)).map_or(vec![], |i| path[..=i].to_vec())
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn solve_impl(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    real: &Realization,
    cfg: &BrConfig,
    parents: &dyn Fn(&[String]) -> Option<Arc<NodeResult>>,
    cancel: &AtomicBool,
    progress: &(dyn Fn(f32) + Sync),
    opts: &Opts,
) -> Result<Solved, String> {
    let node = tree::node_at(spot, path)?;
    if node.to_act.is_none() {
        return Err("the node is not a decision node".into());
    }
    let (opp0, rho0) = match &opts.entry {
        Some(e) => e.clone(),
        None => entry_reaches(spot, path, &node, model, real, cfg, parents, cancel, opts)?,
    };
    let entry = tree::node_at(spot, &entry_path(path))?;
    let pre = PREFLOP.get();
    let query = node.street;
    let lanes = if query == Street::Flop && cfg.sampling.leaf_rivers_per_turn >= 2 { 3 } else { 1 };
    let mut cx = Cx {
        spot,
        leaf: Mutex::new(LeafBuf::Off),
        look: reduced(spot),
        model,
        fixed: None,
        real,
        cfg,
        hero: cfg.exploiting,
        opp: cfg.exploiting.other(),
        query,
        use_buckets: opts.use_buckets,
        ranking: pre.map_or(empty_ranking(), |p| &p.ranking),
        pre,
        cancel,
        progress,
        done: AtomicUsize::new(0),
        total: 0,
        lanes,
        prune_floor: cfg.sampling.prune_mass * mass(&opp0),
        pin: opts.pin,
    };
    cx.total = cx.count_tasks(&entry) * if cfg.want_opponent_evs { 2 } else { 1 };
    let mut w = Worker::new(false);
    let mut out = Out { tape: None, rec: Some(vec![]) };
    cx.prefetch(cx.hero, &mut w, &mut |w| cx.br_val(&entry, &opp0, &rho0, w, &mut Out::default(), None).map(drop))?;
    let cfv = cx.br_val(&entry, &opp0, &rho0, &mut w, &mut out, None);
    *cx.leaf.lock().expect("lock") = LeafBuf::Off;
    let cfv = cfv?;
    let recs = out.rec.take().expect("rec");

    // Root EV and its standard error from the two half-samples.
    let live_sum: f64 = live_weights(&opp0, &entry.board).iter().sum();
    let lane_ev = |l: usize| cfv[l * HANDS..(l + 1) * HANDS].iter().sum::<f64>() / live_sum;
    let se = if lanes == 3 { (lane_ev(1) - lane_ev(2)).abs() / 2.0 } else { 0.0 };

    let mut results = build_results(&cx, recs, &rho0, se);
    if !results.iter().any(|r| r.path == path) && cfg.sampling.prune_mass > 0.0 {
        // The requested node sat in a pruned subtree: solve again without pruning.
        let mut c2 = cfg.clone();
        c2.sampling.prune_mass = 0.0;
        return solve_impl(spot, path, model, real, &c2, parents, cancel, progress, opts);
    }
    let mut root_opp = None;
    if cfg.want_opponent_evs {
        root_opp = Some(pass2(&cx, &entry, &opp0, &rho0, &mut results)?);
    }
    if cfg.want_equity {
        if let Some(r) = results.iter_mut().find(|r| r.path == path) {
            fill_equity(&cx, &node, r)?;
        }
    }
    Ok(Solved { results, root_cfv: cfv[..HANDS].to_vec(), root_opp })
}

fn build_results(cx: &Cx, recs: Vec<RecNode>, rho0: &[f32], se: f64) -> Vec<NodeResult> {
    let hero = cx.hero;
    let mut rhos: Vec<Vec<f32>> = Vec::with_capacity(recs.len());
    let mut out = Vec::with_capacity(recs.len());
    for rec in &recs {
        let rho: Vec<f32> = match rec.parent {
            None => rho0.to_vec(),
            Some((p, a)) if recs[p].acting == Some(hero) && cx.fixed.is_some() => rhos[p].iter().enumerate().map(|(h, &r)| r * recs[p].freq[a * HANDS + h]).collect(),
            Some((p, a)) if recs[p].acting == Some(hero) => narrow(&rhos[p], &recs[p].freq[a * HANDS..(a + 1) * HANDS], cx.pin),
            Some((p, _)) => rhos[p].clone(),
        };
        let acting = rec.acting.expect("acting");
        let a_n = rec.actions.len();
        let (reach_vec, other_vec): (&[f32], &[f32]) = if acting == hero { (&rho, &rec.opp_reach) } else { (&rec.opp_reach, &rho) };
        let hands: Vec<u32> = (0..HANDS).filter(|&h| reach_vec[h] > 0.0 && (acting != hero || !rec.evs[h].is_nan())).map(|h| h as u32).collect();
        let mut freqs = Vec::with_capacity(hands.len() * a_n);
        let mut evs = Vec::with_capacity(hands.len() * a_n);
        for &h in &hands {
            for a in 0..a_n {
                freqs.push(rec.freq[a * HANDS + h as usize]);
                evs.push(if acting == hero { rec.evs[a * HANDS + h as usize] } else { f32::NAN });
            }
        }
        let other_hands: Vec<u32> = (0..HANDS).filter(|&h| other_vec[h] > 0.0).map(|h| h as u32).collect();
        let mut r = NodeResult {
            path: rec.path.clone(),
            actions: rec.actions.clone(),
            acting,
            reach: hands.iter().map(|&h| reach_vec[h as usize]).collect(),
            equity: vec![f32::NAN; hands.len()],
            hands,
            freqs,
            evs,
            other_reach: other_hands.iter().map(|&h| other_vec[h as usize]).collect(),
            other_hands,
            summary_ev: f64::NAN,
            total_combos: 0.0,
            se_root: se,
            quality: quality(cx.query, &cx.cfg.sampling),
        };
        if acting == hero {
            finish_node(&mut r);
        } else {
            r.total_combos = r.reach.iter().map(|&x| f64::from(x)).sum();
        }
        rhos.push(rho);
        out.push(r);
    }
    out
}

/// Fills the opponent nodes' EVs. Returns the opponent's value vector at the entry node.
fn pass2(cx: &Cx, entry: &NodeState, opp0: &[f32], rho0: &[f32], results: &mut [NodeResult]) -> Result<Vec<f64>, String> {
    let mut w = Worker::new(false);
    let (root, evs) = {
        let by_path: HashMap<&[String], usize> = results.iter().enumerate().map(|(i, r)| (r.path.as_slice(), i)).collect();
        let mut dry = Pass2 { results, by_path: by_path.clone(), evs: vec![], tape: None };
        cx.prefetch(cx.opp, &mut w, &mut |w| cx.opp_val(entry, opp0, rho0, w, &mut dry).map(drop))?;
        let mut p2 = Pass2 { results, by_path, evs: vec![], tape: None };
        let root = cx.opp_val(entry, opp0, rho0, &mut w, &mut p2);
        *cx.leaf.lock().expect("lock") = LeafBuf::Off;
        let root = root?;
        (root, std::mem::take(&mut p2.evs))
    };
    for (i, dense) in evs {
        let r = &mut results[i];
        let a_n = r.actions.len();
        for (k, &h) in r.hands.iter().enumerate() {
            for a in 0..a_n {
                r.evs[k * a_n + a] = dense[a * HANDS + h as usize];
            }
        }
        finish_node(r);
    }
    Ok(root)
}

/// Equity of the acting seat's hands against the other seat's reach (SPEC_D 3.8).
fn fill_equity(cx: &Cx, node: &NodeState, r: &mut NodeResult) -> Result<(), String> {
    let mut other = vec![0f32; HANDS];
    for (k, &h) in r.other_hands.iter().enumerate() {
        other[h as usize] = r.other_reach[k];
    }
    let board = &node.board;
    let mut w = Worker::new(false);
    let eq: Vec<f64> = match board.len() {
        0 => {
            let pre = cx.pre.ok_or("preflop data is not installed")?;
            let by_class = pre.class_equity(&other);
            (0..HANDS).map(|h| f64::from(by_class[pre.class_of_hand[h] as usize])).collect()
        }
        5 => {
            let b: [u8; 5] = board[..5].try_into().expect("5 cards");
            w.sweeper.river(evaluator(), b, ones(), &other, &mut w.tallies);
            w.tallies.iter().map(|t| if t.total > 0.0 { (t.below + 0.5 * t.tied) / t.total } else { 0.0 }).collect()
        }
        n => {
            let deck: Vec<u8> = (0..52u8).filter(|c| !board.contains(c)).collect();
            let runs: Vec<[u8; 2]> = if n == 4 {
                deck.iter().map(|&c| [c, 0]).collect()
            } else {
                let all: Vec<[u8; 2]> = deck.iter().flat_map(|&t| deck.iter().filter(move |&&c| c != t).map(move |&c| [t, c])).collect();
                pick(all.len(), 256, 0).into_iter().map(|i| all[i]).collect()
            };
            let chunks: Vec<&[[u8; 2]]> = runs.chunks(RUN_CHUNK).collect();
            let mut sums = vec![(0.0f64, 0.0f64); HANDS];
            cx.par_ordered(
                chunks.len(),
                &mut w,
                &|t, _| Ok(sweep::sweep_runouts(evaluator(), board, chunks[t], ones(), &other, 1)),
                &mut |_, part: Vec<(f64, f64)>| {
                    for (s, p) in sums.iter_mut().zip(part) {
                        s.0 += p.0;
                        s.1 += p.1;
                    }
                },
            )?;
            sums.iter().map(|&(won, tot)| if tot > 0.0 { won / tot } else { 0.0 }).collect()
        }
    };
    r.equity = r.hands.iter().map(|&h| eq[h as usize] as f32).collect();
    Ok(())
}

/// One pass from the entry node of `path`'s street (or the preflop root); returns every betting
/// node of that street, the queried node included. Ancestor passes run first when `parents` does
/// not hold them. `cancel` is checked between tasks; `progress` is called as tasks finish.
///
/// A preflop path needs the layer A data (`install_preflop`). With `want_opponent_evs` false the
/// opponent nodes carry NaN EVs; `solve_opponent_evs` fills them later without repeating pass 1.
/// With `want_equity` only the queried node gets its equity.
pub fn solve_street(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    parents: &dyn Fn(&[String]) -> Option<std::sync::Arc<NodeResult>>,
    cancel: &std::sync::atomic::AtomicBool,
    progress: &(dyn Fn(f32) + Sync),                                   // share of the pass done, 0..1
) -> Result<Vec<NodeResult>, String> {
    solve_impl(spot, path, model, realization, config, parents, cancel, progress, &Opts { use_buckets: true, entry: None, pin: None }).map(|s| s.results)
}

/// `solve_street` for Practice: `pin` (a hand index) keeps its reach through every hero action on the
/// path, so the hero's real hand can still be graded after a mistake (SPEC_D 0). The earlier streets are
/// the ones in `parents` or solved without the pin, which does not change any best-response value.
#[allow(clippy::too_many_arguments)]
pub fn solve_street_pinned(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    pin: Option<usize>,
    parents: &dyn Fn(&[String]) -> Option<std::sync::Arc<NodeResult>>,
    cancel: &std::sync::atomic::AtomicBool,
    progress: &(dyn Fn(f32) + Sync),
) -> Result<Vec<NodeResult>, String> {
    solve_impl(spot, path, model, realization, config, parents, cancel, progress, &Opts { use_buckets: true, entry: None, pin }).map(|s| s.results)
}

/// Like `solve_street` but from given entry reaches (opponent, hero) instead of the ancestors'
/// results, and with the opponent model's bucket inputs optional. For tools and benchmarks.
#[allow(clippy::too_many_arguments)]
pub fn solve_street_from(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    entry: (Vec<f32>, Vec<f32>),
    use_buckets: bool,
    cancel: &AtomicBool,
    progress: &(dyn Fn(f32) + Sync),
) -> Result<Vec<NodeResult>, String> {
    solve_impl(spot, path, model, realization, config, &|_| None, cancel, progress, &Opts { use_buckets, entry: Some(entry), pin: None }).map(|s| s.results)
}

/// Pass 2 on its own: the opponent nodes of `results` (the output of `solve_street` for the same
/// street) with their EVs filled in. Other nodes are returned unchanged.
#[allow(clippy::too_many_arguments)]
pub fn solve_opponent_evs(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    results: &[NodeResult],
    cancel: &AtomicBool,
    progress: &(dyn Fn(f32) + Sync),
) -> Result<Vec<NodeResult>, String> {
    solve_opponent_evs_impl(spot, path, model, realization, config, results, cancel, progress, true).map(|(r, _)| r)
}

#[allow(clippy::too_many_arguments)]
/// `solve_opponent_evs` with the bucket inputs optional; also returns the opponent value vector at the entry node.
pub fn solve_opponent_evs_impl(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    results: &[NodeResult],
    cancel: &AtomicBool,
    progress: &(dyn Fn(f32) + Sync),
    use_buckets: bool,
) -> Result<(Vec<NodeResult>, Vec<f64>), String> {
    let node = tree::node_at(spot, path)?;
    let entry = tree::node_at(spot, &entry_path(path))?;
    let first = results.iter().find(|r| r.path == entry.path).ok_or("results do not hold the entry node of the street")?;
    let dense = |hands: &[u32], reach: &[f32]| {
        let mut v = vec![0f32; HANDS];
        hands.iter().zip(reach).for_each(|(&h, &r)| v[h as usize] = r);
        v
    };
    let hero = config.exploiting;
    let (opp0, rho0) = if first.acting == hero {
        (dense(&first.other_hands, &first.other_reach), dense(&first.hands, &first.reach))
    } else {
        (dense(&first.hands, &first.reach), dense(&first.other_hands, &first.other_reach))
    };
    let pre = PREFLOP.get();
    let mut cx = Cx {
        spot,
        leaf: Mutex::new(LeafBuf::Off),
        look: reduced(spot),
        model,
        fixed: None,
        real: realization,
        cfg: config,
        hero,
        opp: hero.other(),
        query: node.street,
        use_buckets,
        ranking: pre.map_or(empty_ranking(), |p| &p.ranking),
        pre,
        cancel,
        progress,
        done: AtomicUsize::new(0),
        total: 0,
        lanes: 1,
        prune_floor: config.sampling.prune_mass * mass(&opp0),
        pin: None,
    };
    cx.total = cx.count_tasks(&entry);
    let mut out = results.to_vec();
    let root = pass2(&cx, &entry, &opp0, &rho0, &mut out)?;
    Ok((out, root))
}

/// The opponent's frequencies at the node of `path` without a best response: its reach is walked down
/// the path with the model's own policy, so the answer takes milliseconds where a turn pass takes a
/// minute. Hero's reach is its full range (SPEC_D 0). EVs are NaN until pass 2. The node must be one
/// where the opponent acts.
pub fn opponent_node(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    config: &BrConfig,
) -> Result<NodeResult, String> {
    let opp = config.exploiting.other();
    let pre = PREFLOP.get();
    let never = AtomicBool::new(false);
    let real = Realization::identity();
    let cx = Cx {
        spot,
        leaf: Mutex::new(LeafBuf::Off),
        look: reduced(spot),
        model,
        fixed: None,
        real: &real,
        cfg: config,
        hero: config.exploiting,
        opp,
        query: Street::River,
        use_buckets: true,
        ranking: pre.map_or(empty_ranking(), |p| &p.ranking),
        pre,
        cancel: &never,
        progress: &|_| {},
        done: AtomicUsize::new(0),
        total: 0,
        lanes: 1,
        prune_floor: 0.0,
        pin: None,
    };
    let mut w = Worker::new(false);
    let mut reach = ones().to_vec();
    let mut node = tree::root_node(spot);
    let mut policy = vec![];
    for (i, step) in path.iter().enumerate().chain([(path.len(), &String::new())]) {
        if node.to_act == Some(opp) {
            policy = cx.actor_policy(&node, &reach, &mut w, false);
            if i < path.len() {
                let a = node.actions.iter().position(|x| x.id == *step).ok_or("action not legal at this node")?;
                reach.iter_mut().enumerate().for_each(|(h, r)| *r *= policy[a * HANDS + h]);
            }
        } else if i == path.len() {
            return Err("the opponent does not act at this node".into());
        }
        if i == path.len() {
            break;
        }
        node = tree::apply_step(spot, &node, step)?;
        if tree::is_board_step(step) {
            mask_board(&mut reach, &node.board);
        }
    }
    let a_n = node.actions.len();
    let mut hero_reach = ones().to_vec();
    mask_board(&mut hero_reach, &node.board);
    let hands: Vec<u32> = (0..HANDS).filter(|&h| reach[h] > 0.0).map(|h| h as u32).collect();
    let other_hands: Vec<u32> = (0..HANDS).filter(|&h| hero_reach[h] > 0.0).map(|h| h as u32).collect();
    let r = NodeResult {
        path: path.to_vec(),
        actions: node.actions.iter().map(|a| a.id.clone()).collect(),
        acting: opp,
        reach: hands.iter().map(|&h| reach[h as usize]).collect(),
        freqs: hands.iter().flat_map(|&h| (0..a_n).map(move |a| (a, h))).map(|(a, h)| policy[a * HANDS + h as usize]).collect(),
        evs: vec![f32::NAN; hands.len() * a_n],
        equity: vec![f32::NAN; hands.len()],
        total_combos: hands.iter().map(|&h| f64::from(reach[h as usize])).sum(),
        hands,
        other_reach: vec![1.0; other_hands.len()],
        other_hands,
        summary_ev: f64::NAN,
        se_root: 0.0,
        quality: quality(node.street, &config.sampling),
    };
    Ok(r)
}

/// Value of a fixed hero strategy at the node of `path`, started from full ranges on both sides
/// (no ancestor history). The node must be a hero decision; the result has the same shape as the
/// best response's, with hero's frequencies taken from the policy (SPEC_D 6, test 2).
pub fn evaluate_fixed(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    hero: &dyn HeroPolicy,
    config: &BrConfig,
) -> Result<NodeResult, String> {
    evaluate_fixed_impl(spot, path, model, hero, config, true)
}

pub(crate) fn evaluate_fixed_impl(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    hero: &dyn HeroPolicy,
    config: &BrConfig,
    use_buckets: bool,
) -> Result<NodeResult, String> {
    let node = tree::node_at(spot, path)?;
    if node.to_act != Some(config.exploiting) {
        return Err("evaluate_fixed needs a node where the exploiting seat acts".into());
    }
    let mut full = vec![1f32; HANDS];
    mask_board(&mut full, &node.board);
    let pre = PREFLOP.get();
    let never = AtomicBool::new(false);
    let real = Realization::identity();
    let cx = Cx {
        spot,
        leaf: Mutex::new(LeafBuf::Off),
        look: reduced(spot),
        model,
        fixed: Some(hero),
        real: &real,
        cfg: config,
        hero: config.exploiting,
        opp: config.exploiting.other(),
        query: node.street,
        use_buckets,
        ranking: pre.map_or(empty_ranking(), |p| &p.ranking),
        pre,
        cancel: &never,
        progress: &|_| {},
        done: AtomicUsize::new(0),
        total: 0,
        lanes: 1,
        prune_floor: 0.0,
        pin: None,
    };
    let mut w = Worker::new(false);
    let mut out = Out { tape: None, rec: Some(vec![]) };
    cx.br_val(&node, &full, &full, &mut w, &mut out, None)?;
    let recs = out.rec.take().expect("rec");
    let mut results = build_results(&cx, recs, &full, 0.0);
    let mut r = results.swap_remove(0);
    r.quality = quality(node.street, &cx.cfg.sampling);
    Ok(r)
}

#[cfg(test)]
#[path = "br_tests.rs"]
mod tests;
