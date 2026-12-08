//! Writes the layer A table and its manifest:
//! `cargo run --release --bin build_table -- [--boards-equity N] [--boards-nuts N] [--seed S] [--threads T] [--out DIR]`.
//! Defaults: board counts from the pilot runs (max SE about 0.001 on every column).

use plo4_engine::{canon, equity_stats, eval::Evaluator, nuts_stats, table};
use std::{fs, path::PathBuf, process::Command};

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn SetThreadExecutionState(flags: u32) -> u32;
}

/// Asks Windows not to idle-sleep while the build runs (ES_CONTINUOUS | ES_SYSTEM_REQUIRED).
fn keep_awake() {
    #[cfg(windows)]
    // SAFETY: plain Win32 call with constant flags; it touches no memory of ours.
    unsafe {
        SetThreadExecutionState(0x8000_0000 | 0x0000_0001);
    }
}

fn main() -> std::io::Result<()> {
    keep_awake();
    let mut args = std::env::args().skip(1);
    let (mut boards_equity, mut boards_nuts, mut seed) = (400_000u64, 100_000u64, 1u64);
    let mut threads = std::thread::available_parallelism().map_or(1, |n| n.get());
    let mut dir = PathBuf::from("out");
    while let Some(flag) = args.next() {
        let value = args.next().unwrap_or_else(|| panic!("{flag} needs a value"));
        let num = || value.parse::<u64>().unwrap_or_else(|_| panic!("{flag}: not a number: {value}"));
        match flag.as_str() {
            "--boards-equity" => boards_equity = num(),
            "--boards-nuts" => boards_nuts = num(),
            "--seed" => seed = num(),
            "--threads" => threads = num() as usize,
            "--out" => dir = PathBuf::from(&value),
            _ => panic!("unknown flag {flag}"),
        }
    }
    let git_commit = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map_or("unknown".into(), |o| String::from_utf8_lossy(&o.stdout).trim().to_string());

    let classes = canon::enumerate();
    let eval = Evaluator::new();
    let eq = equity_stats::compute(&eval, &classes, boards_equity, seed, threads);
    let nuts = nuts_stats::compute(&eval, &classes, boards_nuts, seed, threads);
    let (data, manifest) = table::assemble(&classes, &eq, &nuts, &table::RunInfo { seed, git_commit });
    table::read(&data, &manifest).expect("freshly built table must validate");
    fs::create_dir_all(&dir)?;
    fs::write(dir.join("static.bin"), &data)?;
    fs::write(dir.join("static.json"), manifest)?;
    println!("{} rows, {} bytes -> {}", classes.list.len(), data.len(), dir.display());
    Ok(())
}
