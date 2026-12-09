//! Engine commands for the desktop app: `init` loads the table, the shell registers the commands.
//! Payloads mirror `src/engine/types.ts`.
//!
//! `engine_analyze` takes a raw binary body (270,725 little-endian f32 weights, indexed by combo
//! id) and the cards in two headers: `x-hero` (4 card codes) and `x-board` (0, 3, 4 or 5 codes),
//! comma-separated decimal, code = rank * 4 + suit. `engine_top_range` answers with raw bytes of
//! the same f32 layout.

use plo4_engine::api::{Analysis, DecideRequest, Engine};
use plo4_engine::canon::HANDS;
use plo4_engine::decide::{Archetype, Seat};
use plo4_engine::runout::RunoutFeatures;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    Manager, State,
};

pub struct EngineState(Result<Loaded, String>, Jobs);

/// Running `engine_decide` jobs by the client's request id: cancel flag and progress (f32 bits).
#[derive(Default)]
struct Jobs(Mutex<HashMap<u64, Arc<Job>>>);

#[derive(Default)]
struct Job {
    cancel: AtomicBool,
    progress: AtomicU32,
}

/// Removes the job when the command ends, however it ends.
struct JobGuard<'a>(&'a Jobs, u64);
impl Drop for JobGuard<'_> {
    fn drop(&mut self) {
        self.0 .0.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.1);
    }
}

struct Loaded {
    engine: Arc<Engine>,
    manifest: serde_json::Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    schema_version: u64,
    rows: u64,
    seed: u64,
    equity_boards: u64,
    nuts_boards: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflopStats {
    class_id: u16,
    multiplicity: u16,
    eq_random: f64,
    tiers: [f64; 6],
    p_nuts: f64,
    p_nuts_by_cat: [f64; 4],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Features {
    runouts: usize,
    eq_now: f64,
    eq_deciles: [f64; 9],
    eq_variance: f64,
    p_nuts: f64,
    p_cat: [f64; 9],
    eq_given_cat: [Option<f64>; 9],
    p_nuts_by_cat: [f64; 9],
    cur_strength_pct: Option<f64>,
    n_outs_nut: Option<u8>,
    n_outs_strong: Option<u8>,
    blocker_delta_eq: f64,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AnalysisDto {
    Preflop { eq_now: f64, boards: usize },
    Postflop { features: Features },
}

impl From<RunoutFeatures> for Features {
    fn from(f: RunoutFeatures) -> Self {
        Features {
            runouts: f.runouts,
            eq_now: f.eq_now,
            eq_deciles: f.eq_deciles,
            eq_variance: f.eq_variance,
            p_nuts: f.p_nuts,
            p_cat: f.p_cat,
            eq_given_cat: f.eq_given_cat,
            p_nuts_by_cat: f.p_nuts_by_cat,
            cur_strength_pct: f.cur_strength_pct,
            n_outs_nut: f.n_outs_nut,
            n_outs_strong: f.n_outs_strong,
            blocker_delta_eq: f.blocker_delta_eq,
        }
    }
}

impl From<Analysis> for AnalysisDto {
    fn from(a: Analysis) -> Self {
        match a {
            Analysis::Preflop { eq_now, boards } => AnalysisDto::Preflop { eq_now, boards },
            Analysis::Postflop(f) => AnalysisDto::Postflop { features: f.into() },
        }
    }
}

fn loaded(state: &EngineState) -> Result<&Loaded, String> {
    state.0.as_ref().map_err(|e| format!("engine table failed to load: {e}"))
}

fn cards<const N: usize>(codes: &[u8]) -> Result<[u8; N], String> {
    codes.try_into().map_err(|_| format!("expected {N} cards, got {}", codes.len()))
}

fn parse_codes(request: &Request<'_>, name: &str) -> Result<Vec<u8>, String> {
    let text = request
        .headers()
        .get(name)
        .ok_or(format!("missing header {name}"))?
        .to_str()
        .map_err(|e| e.to_string())?;
    text.split(',')
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim().parse::<u8>().map_err(|_| format!("bad card code in {name}: {s}")))
        .collect()
}

#[tauri::command]
pub fn engine_info(state: State<'_, EngineState>) -> Result<EngineInfo, String> {
    let m = &loaded(&state)?.manifest;
    let num = |v: Option<&serde_json::Value>| v.and_then(|x| x.as_u64()).ok_or("manifest field missing".to_string());
    Ok(EngineInfo {
        schema_version: num(m.get("schema_version"))?,
        rows: num(m.get("rows"))?,
        seed: num(m.get("seed"))?,
        equity_boards: num(m.pointer("/sample_counts/equity_boards"))?,
        nuts_boards: num(m.pointer("/sample_counts/nuts_boards"))?,
    })
}

#[tauri::command]
pub fn engine_preflop(state: State<'_, EngineState>, hand: Vec<u8>) -> Result<PreflopStats, String> {
    let s = loaded(&state)?.engine.try_preflop(cards::<4>(&hand)?)?;
    Ok(PreflopStats {
        class_id: s.class_id,
        multiplicity: s.multiplicity,
        eq_random: s.eq_random,
        tiers: s.tiers,
        p_nuts: s.p_nuts,
        p_nuts_by_cat: s.p_nuts_by_cat,
    })
}

/// Heavy work runs on a blocking thread, so the UI thread and the async runtime stay free.
#[tauri::command]
pub async fn engine_analyze(state: State<'_, EngineState>, request: Request<'_>) -> Result<AnalysisDto, String> {
    let engine = loaded(&state)?.engine.clone();
    let hero = cards::<4>(&parse_codes(&request, "x-hero")?)?;
    let board = parse_codes(&request, "x-board")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("weights must be sent as a raw binary body".into());
    };
    if bytes.len() != HANDS * 4 {
        return Err(format!("expected {} weight bytes, got {}", HANDS * 4, bytes.len()));
    }
    let weights: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get());
    tauri::async_runtime::spawn_blocking(move || engine.try_analyze(hero, &board, &weights, threads))
        .await
        .map_err(|e| e.to_string())?
        .map(AnalysisDto::from)
}

#[tauri::command]
pub async fn engine_top_range(state: State<'_, EngineState>, fraction: f64) -> Result<Response, String> {
    let engine = loaded(&state)?.engine.clone();
    let range = tauri::async_runtime::spawn_blocking(move || engine.top_range(fraction))
        .await
        .map_err(|e| e.to_string())?;
    Ok(Response::new(range.iter().flat_map(|w| w.to_le_bytes()).collect::<Vec<u8>>()))
}

fn seat(name: &str) -> Result<Seat, String> {
    match name {
        "SB" => Ok(Seat::Sb),
        "BB" => Ok(Seat::Bb),
        _ => Err(format!("exploiting seat must be SB or BB, got {name}")),
    }
}

fn archetype(name: &str) -> Result<Archetype, String> {
    match name {
        "nit" => Ok(Archetype::Nit),
        "tag" => Ok(Archetype::Tag),
        "lag" => Ok(Archetype::Lag),
        "station" => Ok(Archetype::Station),
        "maniac" => Ok(Archetype::Maniac),
        _ => Err(format!("unknown archetype {name}")),
    }
}

/// Layer D best response (SPEC_D 5): raw response in the wire format of SPEC_D 5.3. `params` holds the
/// 32 profile values; `want_opponent_evs` asks for pass 2 at opponent nodes, `solve_street` for the street's pass at one. The work runs on a
/// blocking thread; `engine_decide_cancel` and `engine_decide_progress` take the same `request_id`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn engine_decide(
    state: State<'_, EngineState>,
    spot_id: String,
    path: Vec<String>,
    exploiting_seat: String,
    archetype_name: String,
    params: Vec<f32>,
    want_equity: bool,
    want_opponent_evs: bool,
    solve_street: bool,
    pin_hand: Option<usize>,
    request_id: u64,
) -> Result<Response, String> {
    let engine = loaded(&state)?.engine.clone();
    let request = DecideRequest {
        spot_id,
        path,
        exploiting: seat(&exploiting_seat)?,
        params,
        archetype: archetype(&archetype_name)?,
        want_equity,
        want_opponent_evs,
        solve_street,
        pin_hand,
    };
    let job = Arc::new(Job::default());
    state.1 .0.lock().unwrap_or_else(|e| e.into_inner()).insert(request_id, job.clone());
    let _guard = JobGuard(&state.1, request_id);
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let progress = |p: f32| job.progress.store(p.to_bits(), Relaxed);
        engine.decide(&request, &job.cancel, &progress)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

/// Sets the cancel flag of a running `engine_decide`; unknown ids are ignored.
#[tauri::command]
pub fn engine_decide_cancel(state: State<'_, EngineState>, request_id: u64) {
    if let Some(job) = state.1 .0.lock().unwrap_or_else(|e| e.into_inner()).get(&request_id) {
        job.cancel.store(true, Relaxed);
    }
}

/// Share of the running job done, 0..1 (0 for unknown ids).
#[tauri::command]
pub fn engine_decide_progress(state: State<'_, EngineState>, request_id: u64) -> f32 {
    state.1 .0.lock().unwrap_or_else(|e| e.into_inner()).get(&request_id).map_or(0.0, |j| f32::from_bits(j.progress.load(Relaxed)))
}

fn load(app: &tauri::App) -> Result<Loaded, String> {
    let path = |name: &str| app.path().resolve(name, tauri::path::BaseDirectory::Resource).map_err(|e| e.to_string());
    let bin = std::fs::read(path("data/static.bin")?).map_err(|e| format!("static.bin: {e}"))?;
    let json = std::fs::read_to_string(path("data/static.json")?).map_err(|e| format!("static.json: {e}"))?;
    let manifest = serde_json::from_str(&json).map_err(|e| format!("static.json: {e}"))?;
    Ok(Loaded { engine: Arc::new(Engine::load(&bin, &json)?), manifest })
}

/// Loads the bundled table into managed state; a failure is kept and reported by `engine_info`.
pub fn init(app: &tauri::App) {
    app.manage(EngineState(load(app), Jobs::default()));
}
