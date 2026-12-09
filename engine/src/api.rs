//! Engine API for the desktop app. The `try_` forms return errors instead of panicking.

use crate::{
    canon::{self, Classes, CLASSES, HANDS},
    equity_stats::tier_class_weights,
    eval::Evaluator,
    pairtable::{build, card_mask},
    range::{tally, LiveRange},
    rng,
    runout::{self, RunoutFeatures, RunoutOptions},
    table::{self, dequantize, Row},
    decide::{
        br::{self, BrConfig, NodeResult, PreflopData, Sampling},
        opponent::{preflop_ranking, ProfileModel},
        realization::Realization,
        tree, Archetype, Profile, Seat, NUM_PARAMS,
    },
    Tally,
};
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

/// Complete boards sampled for a preflop analysis.
const PREFLOP_BOARDS: usize = 2000;
const PREFLOP_SEED: u64 = 1;

pub struct Engine {
    eval: Evaluator,
    classes: Classes,
    rows: Vec<Row>,
    /// Dequantized `eq_random` per class, the ranking behind `top_range`.
    eq_random: Vec<f64>,
    realization: Realization,
    cache: Mutex<Cache>,
    /// One lock per street being solved, so a second request for it waits for the first one's result.
    solving: Mutex<HashMap<StreetKey, Arc<Mutex<()>>>>,
}

/// Seed of every sampled pass (SPEC_D 5.2).
const DECIDE_SEED: u64 = 1;
/// Byte limit of the layer D result cache (SPEC_D 5.2). A solved street holds 150-250 MB (every node keeps
/// all its live hands), so a whole line from the preflop to the river needs about 800 MB; 192 MB held one street
/// and made every request re-solve its ancestors.
const CACHE_BYTES: usize = 768 << 20;
const WIRE_MAGIC: u32 = 0x4443_5048;

/// Request validated at the boundary; errors, never panics.
pub struct DecideRequest {
    pub spot_id: String,
    pub path: Vec<String>,
    pub exploiting: Seat,
    /// `NUM_PARAMS` values, the order of `decide::PARAM_NAMES`.
    pub params: Vec<f32>,
    /// For the realisation factors; part of the cache key.
    pub archetype: Archetype,
    /// Equity of the queried node; honoured when the street is solved, not for a cached street.
    pub want_equity: bool,
    /// Opponent-node EVs (pass 2, SPEC_D 3.5): false answers frequencies first with NaN EVs.
    pub want_opponent_evs: bool,
    /// Run the street's best-response pass even at an opponent node, so a later request for a hero node
    /// of the street finds it cached (the client starts it when the street is dealt).
    pub solve_street: bool,
    /// Practice: this hand index keeps its reach through every hero action on the path (SPEC_D 0).
    /// Part of the cache key of the queried street. Study never sets it.
    pub pin_hand: Option<usize>,
}

/// `(profile hash, archetype, seat, spot, street entry path)`: one entry holds every node of a street.
type StreetKey = (u64, u8, u8, String);

struct StreetEntry {
    nodes: Vec<Arc<NodeResult>>,
    bytes: usize,
    tick: u64,
}

/// LRU by bytes over solved streets.
struct Cache {
    map: HashMap<StreetKey, StreetEntry>,
    bytes: usize,
    limit: usize,
    tick: u64,
}

fn node_bytes(n: &NodeResult) -> usize {
    4 * (n.hands.len() * (2 + 2 * n.actions.len() + 1) + n.other_hands.len() * 2)
}

impl Cache {
    fn new(limit: usize) -> Cache {
        Cache { map: HashMap::new(), bytes: 0, limit, tick: 0 }
    }
    fn get(&mut self, key: &StreetKey) -> Option<Vec<Arc<NodeResult>>> {
        self.tick += 1;
        let tick = self.tick;
        self.map.get_mut(key).map(|e| {
            e.tick = tick;
            e.nodes.clone()
        })
    }
    fn put(&mut self, key: StreetKey, nodes: Vec<Arc<NodeResult>>) {
        self.tick += 1;
        let bytes = nodes.iter().map(|n| node_bytes(n)).sum();
        if let Some(old) = self.map.insert(key.clone(), StreetEntry { nodes, bytes, tick: self.tick }) {
            self.bytes -= old.bytes;
        }
        self.bytes += bytes;
        while self.bytes > self.limit && self.map.len() > 1 {
            let oldest = self.map.iter().filter(|(k, _)| **k != key).min_by_key(|(_, e)| e.tick).map(|(k, _)| k.clone());
            let Some(k) = oldest else { break };
            self.bytes -= self.map.remove(&k).map_or(0, |e| e.bytes);
        }
    }
}

fn lock_gate(map: &Mutex<HashMap<StreetKey, Arc<Mutex<()>>>>, key: StreetKey) -> Arc<Mutex<()>> {
    map.lock().unwrap_or_else(|e| e.into_inner()).entry(key).or_default().clone()
}

/// The street a decision path belongs to: everything up to its last board step.
fn entry_path(path: &[String]) -> &[String] {
    path.iter().rposition(|s| tree::is_board_step(s)).map_or(&path[..0], |i| &path[..=i])
}

fn encode(r: &NodeResult) -> Vec<u8> {
    let (n, m, a) = (r.hands.len(), r.other_hands.len(), r.actions.len());
    let mut out = Vec::with_capacity(48 + 4 * (n * (3 + 2 * a) + 2 * m));
    for v in [WIRE_MAGIC, 1, a as u32, n as u32, m as u32, u32::from(r.quality)] {
        out.extend(v.to_le_bytes());
    }
    for v in [r.summary_ev, r.total_combos, r.se_root] {
        out.extend(v.to_le_bytes());
    }
    r.hands.iter().for_each(|v| out.extend(v.to_le_bytes()));
    for part in [&r.reach, &r.freqs, &r.evs, &r.equity] {
        part.iter().for_each(|v| out.extend(v.to_le_bytes()));
    }
    // The other seat's hands and reach follow (the range of `getRange`).
    r.other_hands.iter().for_each(|v| out.extend(v.to_le_bytes()));
    r.other_reach.iter().for_each(|v| out.extend(v.to_le_bytes()));
    out
}

#[derive(Clone, Debug, PartialEq)]
pub struct PreflopStats {
    pub class_id: u16,
    pub multiplicity: u16,
    pub eq_random: f64,
    pub tiers: [f64; 6],
    pub p_nuts: f64,
    pub p_nuts_by_cat: [f64; 4],
}

#[derive(Clone, Debug, PartialEq)]
pub enum Analysis {
    Preflop { eq_now: f64, boards: usize },
    Postflop(RunoutFeatures),
}

/// Cards in 0..52, no repeats.
fn check_distinct(cards: &[u8]) -> Result<(), String> {
    let mut seen = 0u64;
    for &c in cards {
        if c >= 52 {
            return Err(format!("card code {c} out of range"));
        }
        if seen >> c & 1 == 1 {
            return Err(format!("card code {c} appears twice"));
        }
        seen |= 1 << c;
    }
    Ok(())
}

fn add(a: Tally, b: Tally) -> Tally {
    Tally { below: a.below + b.below, tied: a.tied + b.tied, total: a.total + b.total }
}

impl Engine {
    pub fn load(table: &[u8], manifest: &str) -> Result<Engine, String> {
        let rows = table::read(table, manifest)?;
        if rows.len() != CLASSES || rows.iter().enumerate().any(|(i, r)| usize::from(r.class_id) != i) {
            return Err(format!("table must hold {CLASSES} rows in class order"));
        }
        let classes = canon::enumerate();
        let eq_random: Vec<f64> = rows.iter().map(|r| dequantize(r.eq_random_hu)).collect();
        let tiers: Vec<[f64; 6]> = rows.iter().map(|r| r.eq_vs_t.map(dequantize)).collect();
        // Already installed by an earlier engine in this process: the data is the same, so ignore it.
        br::install_preflop(PreflopData::new(preflop_ranking(&eq_random, &classes), &eq_random, &tiers, &classes));
        let mut realization = Realization::load(include_str!("../data/realization.json"))?;
        realization.set_hand_equities(&eq_random, &classes);
        Ok(Engine { eval: Evaluator::new(), classes, rows, eq_random, realization, cache: Mutex::new(Cache::new(CACHE_BYTES)), solving: Mutex::new(HashMap::new()) })
    }

    /// Best response at a node (SPEC_D 5) in the wire format of SPEC_D 5.3. One pass fills the cache for
    /// the whole street; `cancel` stops a running pass, `progress` reports its share done (0..1).
    pub fn decide(&self, request: &DecideRequest, cancel: &AtomicBool, progress: &(dyn Fn(f32) + Sync)) -> Result<Vec<u8>, String> {
        let spot = tree::spot(&request.spot_id)?;
        let node = tree::node_at(&spot, &request.path)?;
        if node.to_act.is_none() {
            return Err("the node is not a decision node".into());
        }
        if request.params.len() != NUM_PARAMS {
            return Err(format!("expected {NUM_PARAMS} profile values, got {}", request.params.len()));
        }
        let model = ProfileModel { profile: Profile::from_slice(&request.params)? };
        let hash = model.profile.hash();
        if request.pin_hand.is_some_and(|h| h >= HANDS) {
            return Err("pin_hand is not a hand index".into());
        }
        // The pin changes only the reach columns of the street it is solved in, never a value: the earlier
        // streets are shared with unpinned requests. A pinned street is cached under its own key.
        let key = |path: &[String], pin: Option<usize>| -> StreetKey {
            let pin = pin.map_or(String::new(), |h| format!("|pin{h}"));
            (hash, request.archetype as u8, request.exploiting.index() as u8, format!("{}|{}{pin}", spot.id, entry_path(path).join(".")))
        };
        let lock = || self.cache.lock().unwrap_or_else(|e| e.into_inner());
        let find = |path: &[String]| lock().get(&key(path, None)).and_then(|v| v.into_iter().find(|r| r.path == path));
        let threads = std::thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(1).max(1));
        let mut config = BrConfig {
            exploiting: request.exploiting,
            threads,
            sampling: Sampling::plan(node.street, DECIDE_SEED),
            want_equity: false,
            want_opponent_evs: false,
            archetype: request.archetype,
        };
        // Earlier streets first (a path pasted from outside, e.g. Practice, may have none cached): each one's
        // last decision node feeds the next street's reaches, and caching them spares a re-solve per request.
        let boards: Vec<usize> = (0..request.path.len()).filter(|&i| tree::is_board_step(&request.path[i])).collect();
        let stages = boards.len() + 1;
        let staged = |stage: usize| move |p: f32| progress((stage as f32 + p) / stages as f32);
        // Frequencies at an opponent node do not need the best response: answer them at once; the
        // street's pass (and with it pass 2) runs when the client asks for the EVs.
        if !request.want_opponent_evs && !request.solve_street && node.to_act == Some(request.exploiting.other()) && lock().get(&key(&request.path, request.pin_hand)).is_none() {
            return Ok(encode(&br::opponent_node(&spot, &request.path, &model, &config)?));
        }
        let mut street = None;
        for (stage, end) in boards.iter().map(|&i| i.saturating_sub(1)).chain([request.path.len()]).enumerate() {
            let path = &request.path[..end];
            let pin = if stage + 1 == stages { request.pin_hand } else { None };
            street = lock().get(&key(path, pin));
            if street.is_some() {
                continue;
            }
            let gate = lock_gate(&self.solving, key(path, pin));
            let _turn = gate.lock().unwrap_or_else(|e| e.into_inner());
            street = lock().get(&key(path, pin));
            if street.is_some() {
                continue;
            }
            let street_node = tree::node_at(&spot, path)?;
            config.sampling = Sampling::plan(street_node.street, DECIDE_SEED);
            config.want_equity = request.want_equity && stage + 1 == stages;
            let solved = br::solve_street_pinned(&spot, path, &model, &self.realization, &config, pin, &|p| find(p), cancel, &staged(stage))?;
            let nodes: Vec<Arc<NodeResult>> = solved.into_iter().map(Arc::new).collect();
            lock().put(key(path, pin), nodes.clone());
            street = Some(nodes);
        }
        let mut street = street.unwrap_or_default();
        let queried = |nodes: &[Arc<NodeResult>]| nodes.iter().find(|r| r.path == request.path).cloned().ok_or("the node is not in its street's result".to_string());
        let mut result = queried(&street)?;
        // Opponent-node EVs are NaN until pass 2.
        if request.want_opponent_evs && result.acting != request.exploiting && result.summary_ev.is_nan() {
            config.want_opponent_evs = true;
            let owned: Vec<NodeResult> = street.iter().map(|r| (**r).clone()).collect();
            let done = br::solve_opponent_evs(&spot, &request.path, &model, &self.realization, &config, &owned, cancel, progress)?;
            street = done.into_iter().map(Arc::new).collect();
            lock().put(key(&request.path, request.pin_hand), street.clone());
            result = queried(&street)?;
        }
        Ok(encode(&result))
    }

    /// Panics on an invalid hand; see `try_preflop`.
    pub fn preflop(&self, hand: [u8; 4]) -> PreflopStats {
        self.try_preflop(hand).expect("invalid hand")
    }

    pub fn try_preflop(&self, hand: [u8; 4]) -> Result<PreflopStats, String> {
        check_distinct(&hand)?;
        let row = &self.rows[self.classes.of_hand[canon::hand_index(hand)] as usize];
        Ok(PreflopStats {
            class_id: row.class_id,
            multiplicity: row.multiplicity,
            eq_random: dequantize(row.eq_random_hu),
            tiers: row.eq_vs_t.map(dequantize),
            p_nuts: dequantize(row.p_nuts_river),
            p_nuts_by_cat: row.p_nuts_by_cat.map(dequantize),
        })
    }

    /// Empty board: sampled preflop equity. 3 to 5 cards: `runout::features`. Panics on invalid
    /// input; see `try_analyze`.
    pub fn analyze(&self, hero: [u8; 4], board: &[u8], opp_weights: &[f32], threads: usize) -> Analysis {
        self.try_analyze(hero, board, opp_weights, threads).expect("invalid analyze input")
    }

    pub fn try_analyze(&self, hero: [u8; 4], board: &[u8], opp_weights: &[f32], threads: usize) -> Result<Analysis, String> {
        if opp_weights.len() != HANDS {
            return Err(format!("expected {HANDS} weights, got {}", opp_weights.len()));
        }
        if opp_weights.iter().any(|w| !w.is_finite() || *w < 0.0) {
            return Err("weights must be finite and not negative".into());
        }
        if matches!(board.len(), 1 | 2) || board.len() > 5 {
            return Err(format!("board must have 0, 3, 4 or 5 cards, got {}", board.len()));
        }
        let all: Vec<u8> = hero.iter().chain(board).copied().collect();
        check_distinct(&all)?;
        let threads = threads.max(1);
        if board.is_empty() {
            return Ok(self.preflop_equity(hero, opp_weights, threads));
        }
        let opts = RunoutOptions { threads, ..RunoutOptions::default() };
        Ok(Analysis::Postflop(runout::features(&self.eval, hero, board, opp_weights, &opts)))
    }

    /// Weight per hand index; the boundary class gets a fractional weight, as in the tiers.
    pub fn top_range(&self, fraction: f64) -> Vec<f32> {
        let w = tier_class_weights(&self.eq_random, &self.classes, fraction.clamp(0.0, 1.0));
        self.classes.of_hand.iter().map(|&c| w[c as usize] as f32).collect()
    }

    /// Equity against the range over `PREFLOP_BOARDS` fixed-seed boards that miss the hero hand.
    fn preflop_equity(&self, hero: [u8; 4], weights: &[f32], threads: usize) -> Analysis {
        let hero_mask = card_mask(&hero);
        let boards: Vec<[u8; 5]> = (0u64..)
            .map(|i| rng::board(PREFLOP_SEED, i))
            .filter(|b| card_mask(b) & hero_mask == 0)
            .take(PREFLOP_BOARDS)
            .collect();
        let range = LiveRange::new(weights, &hero);
        let (range, eval) = (&range, &self.eval);
        let sum = std::thread::scope(|s| {
            let workers: Vec<_> = boards
                .chunks(boards.len().div_ceil(threads))
                .map(|chunk| {
                    s.spawn(move || {
                        chunk.iter().fold(Tally::default(), |a, b| add(a, tally(&build(eval, b), hero, card_mask(b), range)))
                    })
                })
                .collect();
            workers.into_iter().map(|w| w.join().expect("worker panicked")).fold(Tally::default(), add)
        });
        Analysis::Preflop { eq_now: if sum.total > 0.0 { sum.equity() } else { 0.5 }, boards: boards.len() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::OnceLock;

    const BIN: &[u8] = include_bytes!("../data/static.bin");
    const JSON: &str = include_str!("../data/static.json");

    fn engine() -> &'static Engine {
        static E: OnceLock<Engine> = OnceLock::new();
        E.get_or_init(|| Engine::load(BIN, JSON).expect("table loads"))
    }

    const AAKK: [u8; 4] = [51, 50, 47, 46]; // As Ah Ks Kh

    #[test]
    fn load_rejects_corrupted_table() {
        let mut bad = BIN.to_vec();
        bad[1000] ^= 1;
        assert!(Engine::load(&bad, JSON).is_err());
        assert!(Engine::load(&BIN[..BIN.len() - 70], JSON).is_err());
    }

    #[test]
    fn preflop_matches_table_rows() {
        let e = engine();
        let rows = table::read(BIN, JSON).unwrap();
        for hand in [AAKK, [0, 5, 10, 15], [51, 47, 43, 39]] {
            let s = e.preflop(hand);
            let r = &rows[s.class_id as usize];
            assert_eq!(s.multiplicity, r.multiplicity);
            assert_eq!(s.eq_random, dequantize(r.eq_random_hu));
            assert_eq!(s.tiers, r.eq_vs_t.map(dequantize));
            assert_eq!(s.p_nuts_by_cat, r.p_nuts_by_cat.map(dequantize));
            let mut ranks = hand.map(|c| c >> 2);
            ranks.sort_unstable();
            assert_eq!(r.canon_cards.map(|c| c >> 2), ranks);
        }
    }

    #[test]
    fn top_range_sums_to_fraction_of_hands() {
        for x in [0.0, 0.05, 0.333, 0.75, 1.0] {
            let sum: f64 = engine().top_range(x).iter().map(|&w| f64::from(w)).sum();
            assert!((sum - x * HANDS as f64).abs() < 1.0, "{x}: {sum}");
        }
    }

    #[test]
    fn empty_board_agrees_with_eq_random() {
        let e = engine();
        let ones = vec![1.0f32; HANDS];
        for hand in [AAKK, [0, 5, 10, 15]] {
            let Analysis::Preflop { eq_now, boards } = e.analyze(hand, &[], &ones, 4) else { panic!("not preflop") };
            assert_eq!(boards, PREFLOP_BOARDS);
            // SE of a pooled equity over 2,000 boards is about sqrt(0.08 / 2000) = 0.0063; 3 SE < 0.02.
            let want = e.preflop(hand).eq_random;
            assert!((eq_now - want).abs() < 0.02, "{hand:?}: {eq_now} vs {want}");
        }
    }

    const VECTORS: &str = include_str!("../data/test_vectors.json");

    fn name(h: [u8; 4]) -> String {
        h.iter().map(|&c| format!("{}{}", "23456789TJQKA".as_bytes()[(c >> 2) as usize] as char, "cdhs".as_bytes()[(c & 3) as usize] as char)).collect()
    }

    /// Regenerates the fixture: `cargo test --release regenerate_vectors -- --ignored`.
    /// `comboId` is written equal to `handIndex`; the Vitest test checks it against the app's own id.
    #[test]
    #[ignore]
    fn regenerate_vectors() {
        let e = engine();
        let mut rng = rng::Rng(20261208);
        let mut out = Vec::new();
        for i in 0..50 {
            let hand: [u8; 4] = if i == 0 { AAKK } else { rng.cards() };
            let s = e.preflop(hand);
            let list = |v: &[f64]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",");
            let idx = canon::hand_index(hand);
            out.push(format!(
                "  {{\"hand\":\"{}\",\"comboId\":{idx},\"handIndex\":{idx},\"classId\":{},\"multiplicity\":{},\"eqRandom\":{},\"tiers\":[{}],\"pNuts\":{},\"pNutsByCat\":[{}]}}",
                name(hand), s.class_id, s.multiplicity, s.eq_random, list(&s.tiers), s.p_nuts, list(&s.p_nuts_by_cat)
            ));
        }
        std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/data/test_vectors.json"), format!("[\n{}\n]\n", out.join(",\n"))).unwrap();
    }

    #[test]
    fn test_vectors_match_engine() {
        let hands = VECTORS.split("{\"hand\":\"").skip(1);
        let mut n = 0;
        for chunk in hands {
            let cards: Vec<u8> = (0..4)
                .map(|i| {
                    let s = &chunk.as_bytes()[2 * i..2 * i + 2];
                    ((("23456789TJQKA".find(s[0] as char).unwrap() as u8) << 2) | "cdhs".find(s[1] as char).unwrap() as u8)
                })
                .collect();
            let hand: [u8; 4] = cards.try_into().unwrap();
            let field = |key: &str| -> &str {
                let rest = &chunk[chunk.find(&format!("\"{key}\":")).unwrap() + key.len() + 3..];
                rest[..rest.find([',', '}']).unwrap()].trim()
            };
            let s = e_preflop(hand);
            assert_eq!(field("handIndex").parse::<usize>().unwrap(), canon::hand_index(hand));
            assert_eq!(field("classId").parse::<u16>().unwrap(), s.class_id);
            assert_eq!(field("eqRandom").parse::<f64>().unwrap(), s.eq_random);
            n += 1;
        }
        assert_eq!(n, 50);
    }

    fn e_preflop(h: [u8; 4]) -> PreflopStats {
        engine().preflop(h)
    }

    #[test]
    fn invalid_inputs_are_errors() {
        let e = engine();
        let ones = vec![1.0f32; HANDS];
        assert!(e.try_analyze(AAKK, &[], &ones[1..], 1).is_err());
        assert!(e.try_analyze(AAKK, &[0, 1], &ones, 1).is_err());
        assert!(e.try_analyze(AAKK, &[0, 1, 2, 3, 4, 5], &ones, 1).is_err());
        assert!(e.try_analyze(AAKK, &[51, 0, 1], &ones, 1).is_err(), "board overlaps hero");
        assert!(e.try_analyze([1, 1, 2, 3], &[], &ones, 1).is_err());
        assert!(e.try_analyze([1, 2, 3, 52], &[], &ones, 1).is_err());
        let mut nan = ones.clone();
        nan[0] = f32::NAN;
        assert!(e.try_analyze(AAKK, &[], &nan, 1).is_err());
        assert!(e.try_preflop([5, 5, 6, 7]).is_err());
    }

    fn request(seat: Seat, path: &[&str]) -> DecideRequest {
        DecideRequest {
            spot_id: "hu-100".into(),
            path: path.iter().map(|s| s.to_string()).collect(),
            exploiting: seat,
            params: Profile::preset(Archetype::Tag).params.to_vec(),
            archetype: Archetype::Tag,
            want_equity: false,
            want_opponent_evs: false,
            solve_street: false,
            pin_hand: None,
        }
    }

    #[test]
    fn invalid_decide_requests_are_errors() {
        let e = engine();
        let (never, quiet) = (AtomicBool::new(false), |_: f32| {});
        let go = |r: &DecideRequest| e.decide(r, &never, &quiet);
        let mut r = request(Seat::Sb, &[]);
        r.spot_id = "nope".into();
        assert!(go(&r).is_err());
        assert!(go(&request(Seat::Sb, &["zz"])).is_err(), "unknown action");
        assert!(go(&request(Seat::Sb, &["f"])).is_err(), "terminal node");
        let mut r = request(Seat::Sb, &[]);
        r.params.pop();
        assert!(go(&r).is_err(), "short profile");
        let mut r = request(Seat::Sb, &[]);
        r.params[0] = f32::NAN;
        assert!(go(&r).is_err(), "non-finite parameter");
        r.params[0] = 5.0;
        assert!(go(&r).is_err(), "parameter out of range");
    }

    fn u32_at(b: &[u8], at: usize) -> u32 {
        u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
    }

    #[test]
    fn decide_answers_the_wire_format_and_caches_the_street() {
        let e = engine();
        let (never, quiet) = (AtomicBool::new(false), |_: f32| {});
        let bytes = e.decide(&request(Seat::Sb, &[]), &never, &quiet).unwrap();
        let (a, n, m) = (u32_at(&bytes, 8) as usize, u32_at(&bytes, 12) as usize, u32_at(&bytes, 16) as usize);
        assert_eq!(u32_at(&bytes, 0), WIRE_MAGIC);
        assert_eq!(u32_at(&bytes, 4), 1);
        assert_eq!(u32_at(&bytes, 20), 2, "preflop is depth-limited");
        assert!(a >= 3 && n == HANDS && m == HANDS);
        assert_eq!(bytes.len(), 48 + 4 * (n * (3 + 2 * a) + 2 * m));
        let freqs = 48 + 8 * n;
        let sum: f32 = (0..a).map(|i| f32::from_le_bytes(bytes[freqs + 4 * i..freqs + 4 * i + 4].try_into().unwrap())).sum();
        assert!((sum - 1.0).abs() < 1e-5);
        // Every preflop node is in the cache now: a second node of the street needs no new pass.
        let cached = e.cache.lock().unwrap().map.len();
        let again = e.decide(&request(Seat::Sb, &[]), &never, &quiet).unwrap();
        assert_eq!(again, bytes);
        assert_eq!(e.cache.lock().unwrap().map.len(), cached);
    }

    #[test]
    fn opponent_evs_arrive_with_pass_two() {
        let e = engine();
        let (never, quiet) = (AtomicBool::new(false), |_: f32| {});
        let evs_at = |b: &[u8]| {
            let (a, n) = (u32_at(b, 8) as usize, u32_at(b, 12) as usize);
            let at = 48 + 8 * n + 4 * n * a;
            f32::from_le_bytes(b[at..at + 4].try_into().unwrap())
        };
        // BB exploits, so the SB root is an opponent node.
        let mut r = request(Seat::Bb, &[]);
        let first = e.decide(&r, &never, &quiet).unwrap();
        assert!(evs_at(&first).is_nan());
        r.want_opponent_evs = true;
        let second = e.decide(&r, &never, &quiet).unwrap();
        assert!(!evs_at(&second).is_nan());
        assert_eq!(&first[..20], &second[..20]);
        // The shortcut answers with the same reach and frequencies as the street's pass.
        let (a, n) = (u32_at(&first, 8) as usize, u32_at(&first, 12) as usize);
        let freqs = 48 + 4 * n..48 + 8 * n + 4 * n * a;
        assert_eq!(first[freqs.clone()], second[freqs]);
    }

    #[test]
    fn cache_evicts_the_least_recently_used_street() {
        let node = |n: usize| {
            Arc::new(NodeResult {
                path: vec![],
                actions: vec!["f".into()],
                acting: Seat::Sb,
                hands: vec![0; n],
                reach: vec![1.0; n],
                freqs: vec![1.0; n],
                evs: vec![0.0; n],
                equity: vec![f32::NAN; n],
                other_hands: vec![],
                other_reach: vec![],
                summary_ev: 0.0,
                total_combos: 0.0,
                se_root: 0.0,
                quality: 0,
            })
        };
        let key = |i: u64| (i, 0u8, 0u8, String::new());
        let one = node_bytes(&node(100));
        let mut c = Cache::new(2 * one);
        c.put(key(1), vec![node(100)]);
        c.put(key(2), vec![node(100)]);
        assert!(c.get(&key(1)).is_some());
        c.put(key(3), vec![node(100)]);
        assert!(c.get(&key(2)).is_none() && c.get(&key(1)).is_some() && c.get(&key(3)).is_some());
        assert!(c.bytes <= 2 * one);
    }

    #[test]
    fn a_flop_request_solves_and_caches_the_earlier_street() {
        let e = engine();
        let (never, quiet) = (AtomicBool::new(false), |_: f32| {});
        let bytes = e.decide(&request(Seat::Sb, &["c", "x", "board:Jh7h4d", "x"]), &never, &quiet).unwrap();
        // Hero's range is narrowed to the hands whose best response limps (against TAG, most but not all).
        let n = u32_at(&bytes, 12) as usize;
        assert!(n > 100_000 && n < 211_876, "{n}");
        let reach = 48 + 4 * n;
        assert!((0..n).all(|i| f32::from_le_bytes(bytes[reach + 4 * i..reach + 4 * i + 4].try_into().unwrap()) > 0.0));
        assert!(e.cache.lock().unwrap().map.keys().any(|k| k.3 == "hu-100|"), "the preflop street is cached");
    }

    #[test]
    fn a_pinned_hand_keeps_its_reach_after_a_mistake() {
        let e = engine();
        let (never, quiet) = (AtomicBool::new(false), |_: f32| {});
        let line = ["r100", "c", "board:Jh7h4d"];
        // Hero (BB) called an open; a hand BB would not call with is pinned.
        let mut r = request(Seat::Bb, &line);
        let plain = e.decide(&r, &never, &quiet).unwrap();
        let (a, n) = (u32_at(&plain, 8) as usize, u32_at(&plain, 12) as usize);
        let index = |b: &[u8], i: usize| u32_at(b, 48 + 4 * i) as usize;
        let have: std::collections::HashSet<usize> = (0..n).map(|i| index(&plain, i)).collect();
        let board = [(9u8 << 2) | 2, (5 << 2) | 2, 2 << 2 | 1]; // Jh 7h 4d
        let hand = (0..HANDS).find(|h| !have.contains(h) && crate::decide::tree::parse_card("2c").is_ok() && {
            let cards = canon_cards(*h);
            cards.iter().all(|c| !board.contains(c))
        });
        let Some(hand) = hand else { return };
        r.pin_hand = Some(hand);
        let pinned = e.decide(&r, &never, &quiet).unwrap();
        let m = u32_at(&pinned, 12) as usize;
        assert_eq!(m, n + 1);
        let k = (0..m).find(|&i| index(&pinned, i) == hand).expect("the pinned hand is present");
        let reach = f32::from_le_bytes(pinned[48 + 4 * m + 4 * k..][..4].try_into().unwrap());
        assert_eq!(reach, 1.0);
        let evs = 48 + 8 * m + 4 * m * a + 4 * k * a;
        assert!((0..a).all(|i| f32::from_le_bytes(pinned[evs + 4 * i..][..4].try_into().unwrap()).is_finite()));
        assert!(!r.path.is_empty());
    }

    fn canon_cards(h: usize) -> [u8; 4] {
        for d in 3..52u8 {
            for c in 2..d {
                for b in 1..c {
                    for a in 0..b {
                        if canon::hand_index([a, b, c, d]) == h {
                            return [a, b, c, d];
                        }
                    }
                }
            }
        }
        unreachable!()
    }

    /// Timings of a hero node on each street through `decide`, ancestors included:
    /// `cargo test --release decide_timings -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn decide_timings() {
        let e = engine();
        let (never, quiet) = (AtomicBool::new(false), |_: f32| {});
        let line = ["r100", "c", "board:Jh7h4d", "x", "x", "board:As", "x", "x", "board:2c", "x"];
        for (name, len) in [("preflop", 0), ("flop", 4), ("turn", 7), ("river", 10)] {
            let started = std::time::Instant::now();
            let bytes = e.decide(&request(Seat::Sb, &line[..len]), &never, &quiet).unwrap();
            eprintln!("{name}: {:?} ({} bytes, quality {})", started.elapsed(), bytes.len(), u32_at(&bytes, 20));
        }
        let mut r = request(Seat::Sb, &line[..7]);
        r.path.pop();
        r.want_opponent_evs = true;
        let started = std::time::Instant::now();
        e.decide(&r, &never, &quiet).unwrap();
        eprintln!("turn entry node (opponent's) with pass 2, street already solved: {:?}", started.elapsed());
    }
}
