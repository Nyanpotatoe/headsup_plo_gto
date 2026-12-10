# PLO4 engine

Rust implementation of [SPEC.md](SPEC.md). No crate dependencies. Done: M0 (classes), M1 (static columns), M2 (evaluator and pair table), M3 (nuts, hero range query, whole-range sweep), M4 (offline statistical columns, table file schema 2). Not yet: M5-M7. It is not connected to the web app.

## Commands

Run from `engine/`.

- `cargo test --release`: acceptance tests, including 1M hands against brute force.
- `cargo run --release --bin build_table -- [--boards-equity 400000] [--boards-nuts 100000] [--seed 1] [--threads N] [--out out]`: writes `static.bin` (70-byte rows, schema 2) and `static.json` (manifest). With the defaults it is a long run (see below); it asks Windows not to idle-sleep and prints progress to stderr.
- `cargo run --release --bin validate_table [dir]`: reads a built table, checks it against its manifest and prints the values below.
- `pilot_equity` / `pilot_nuts [boards] [threads] [seed]`: small runs to measure speed and standard error.
- `cargo run --release --bin bench_flop`: single-hand timings below.
- `cargo run --release --bin bench_sweep`: whole-range sweep timings below.
- Independent evaluator check (needs `pip install phevaluator`):
  `cargo run --release --bin dump_showdowns > out/showdowns.txt`, then `python verify/check_phevaluator.py < out/showdowns.txt`.
  Last run with phevaluator 0.6.0: 1,000,000 showdowns, 0 mismatches.

Windows setup used: rustup with the `x86_64-pc-windows-gnu` toolchain (no Visual Studio Build Tools needed).

## Flop timings

Measured 2026-12-05, native release build, Intel Core Ultra 7 355 laptop (8 threads). Runs vary by about 10%.

| What | Time |
|---|---|
| 5-card evaluator, random hands, 1 thread | 200-213 M/s |
| 990 pair tables, full build, 1 thread | 65 ms |
| 990 pair tables, incremental from turn tables, 1 thread | 34 ms |
| Exact flop equity, one hero hand vs uniform range, 1 thread | 262 ms (was 380-430 ms before the turn-table cache) |
| Same, 8 threads | 78 ms (was 110-120 ms) |

Sampled runouts, uniform range, 8 threads, RMS error of equity over 20 spots x 500 draws:

| Runouts | Time | Random | Systematic (every k-th, random offset) |
|---|---|---|---|
| 64 | 4 ms | 2.70 pp | 1.71 pp |
| 128 | 7 ms | 1.84 pp | 1.14 pp |
| 256 | 12 ms | 1.19 pp | 0.60 pp |
| 512 | 23 ms | 0.68 pp | 0.39 pp |

- The range pass is most of the cost: cached-turn pair tables are about 37 of 262 ms.
- Runout weighting (SPEC 5) matters: against an AA** range, the unweighted v0.1 mean was off by -1.5 pp (KsKhQsJh on Ts9h2c) and -1.7 pp (As7s6h5h on 8s4h2c).

## Whole-range sweep (every hero hand at once, exact card removal)

Uniform hero and opponent ranges, all 270,725 hero hands, measured 2026-12-06 with nothing else running. The flop uses all 1,176 runouts because no hero cards are dead.

| What | 1 thread | 8 threads |
|---|---|---|
| River, one board (178,365 hands clear of it) | 0.01 s | not run |
| Turn, 48 rivers | 0.27 s | 0.24 s |
| Flop, 256 sampled runouts | 1.34 s | 1.45 s |
| Flop, exact | 12.7 s (0.047 ms per hero hand) | 6.3 s (0.023 ms per hero hand) |

The single-hand query costs 262 ms per hero hand, so the sweep is about 10,000 times cheaper per hand on the exact flop at 8 threads. Threads help little: the turn and sampled-flop rows do not speed up at all, and the exact flop speeds up only about 2x. Likely cause not yet found; look at how runouts are split across threads.

- Not measured: sampling error against narrow ranges, WebAssembly speed, sweep with fractional weights or heavy cancellation.

## Layer A table (M4)

Built 2026-12-07 with the defaults (seed 1, 400,000 equity boards, 100,000 nuts boards). The build took 8 h 46 min as a below-normal-priority scheduled task; the machine was evidently slowed or asleep for much of it, since a quiet pilot ran about 111 boards/s at 8 threads, which would be about 70 min. The manifest's `git_commit` is `9a15d43`; the binary also had `1a2be3d` (progress lines, keep-awake), which does not change results.

| Column | Max SE | 99th pct SE | Mean SE |
|---|---|---|---|
| eq_random_hu | 0.077 pp | 0.065 pp | 0.043 pp |
| eq_vs_T05 .. T75 | 0.085-0.099 pp | 0.067-0.081 pp | 0.045-0.057 pp |
| p_nuts_river | 0.125 pp | 0.103 pp | 0.055 pp |

Checks (`validate_table`): manifest checksum, width and row count match; multiplicities sum to 270,725; the category split sums to p_nuts_river in every row; the hand-weighted mean of eq_random_hu is 0.50000. Weighted means: tiers T05 0.357, T10 0.380, T20 0.411, T35 0.436, T50 0.454, T75 0.476 (rising with X); p_nuts_river 0.0384 (straight 0.0225, flush 0.0068, full house or better 0.0088, trips or lower 0.0003).

For eyeballing (not checked against outside sources): highest eq_random_hu are double-suited AA with a pair or broadway (AATTds 71.56%, AAJJds 71.24%, AAQQds 70.94%, AAKKds 70.68%, AAJTds 70.61%); lowest are quads (2222 9.25%, 3333 12.19%, 4444 15.41%). 9876ds 50.88% (p_nuts 6.11%), 8632 rainbow 35.72%, AAAA 51.85%.

Not done: a second full build with a different thread count to prove byte-identical output (the unit tests show thread count does not change results on small builds).

## Layer D: harness, leak tests, calibration of R

Spec: [SPEC_D.md](SPEC_D.md) sections 4 and 6. Everything here uses the five preset opponents (`data/profiles.json`), which are assumptions.

- `cargo test --release --test layer_d` (about 50 s): leak directions on 8 seeded river spots (exact passes), best response against check/call, the archetype's own policy and the mock heuristic strategy, and simulation against the computed root EV (40,000 hands per archetype, within 3 SE).
- `cargo run --release --bin harness -- [--hands N] [--flops F] [--seed S] [--threads T] [--seat sb|bb]`: plays hero's best response against each preset from a single-raised-pot flop with uniform ranges to the river and prints the post-flop win rate in bb/100 flops with its SE. Settings chosen for speed, not exactness: flop pass with 2 sampled rivers per turn card, turn passes with 4 sampled rivers (quality 1), river passes exact; each flop deals its turn from 3 pre-drawn cards and each turn its river from 4, so hands share passes. Hands on one flop are correlated, so the SE understates the error for new flops.
- `harness --check [--sims N]`: one exact turn spot (Jh7h4d, As, all 48 rivers), computed root EV against a simulation. About 4 minutes per archetype; the exact turn pass with the real model took 55 s (TAG, 7 threads) in `bench_br turn 7 real`, so the spec's "about 50 s" holds.
- `data/mock_river_spots.bin`: mock heuristic strategies at the big blind's first river decision on the 8 spots (one byte per hand and action but the first, 4.3 MB). Regenerate with `npx vitest run --config scripts/vitest.mock-river-spots.config.ts`.
- `cargo run --release --bin calibrate_r -- [--flops 10] [--turns 1] [--rivers 4] [--seed 1] [--threads 7] [--archetypes nit,tag,lag,station,maniac] [--scenarios srp100,srp60,3bp100,4bp100] [--out out/realization.json] [--uncapped]`: calibration. `--report FILE` compares the preflop decisions under a realization file with R = 1.

### How R is fitted

For each archetype, exploiting seat, pot type (single-raised at 100 and 60 bb, 3-bet and 4-bet pots at 100 bb: the four SPR buckets) and flop (stratified: paired x suitedness, seeded), hero's whole range (every hand, whatever it did before) plays the best response against the opponent's modelled range. At the leaf, `share = (EV + invested) / pot` is compared with the all-in equity (256 systematic run-outs on the flop, all rivers on the turn). Phase A solves turns (two lines per flop: check-check and a called 66% bet) and fits the turn-leaf R; phase B solves flops with that R in the flop-end leaves and fits the flop-leaf R. Preflop passes inside use R = 1 (one iteration, not a fixed point). Per cell (leaf, archetype, seat, SPR bucket, suit pattern x equity quintile) R is the value for which the mean of `min(1, R x eq)` equals the mean of `min(1, share)`, so it matches what the leaf formula can express (`--uncapped` fits the plain ratio instead). Cells with fewer than 3,000 samples fall back to the pattern pool, then the all-class pool, then the nearest SPR bucket, then 1; `fit_levels` in the header counts them. `fit_error` is held out: R from the even flops against the odd flops' cell means, in pot shares.

- Assumptions: the preset opponents; hero's range at each leaf is the full range, not its own preflop best response; the leaf equity ignores card removal against hero's own earlier line; the seat of a hand's owner is the exploiting seat (opponent-hand R in pass 2 reuses it); the quintile edges are those of `eq_random_hu` over all hands.
- Known limit: with the cap `min(1, .)` in the leaf formula the exploit value above the pot cannot be represented. Against the presets hero's realised share is often above 1, so the fit gives R above 1 (1.2-1.6 in the TAG pilot) and hands with R x eq >= 1 (equity above about 65-80%) are all worth a full pot. Removing the cap in `decide/br.rs` and fitting with `--uncapped` is a decision for the owner of that file.

## Layout

`src/canon.rs` classes, `src/features.rs` static columns and file schema, `src/eval.rs` 5-card evaluator (strength 1..7462, larger is stronger), `src/pairtable.rs` pair table, `src/range.rs` hero query: `LiveRange`, `tally` for one board, `equity` over runouts with cached turn tables; `src/nuts.rs` nut strength with exact hero removal; `src/sweep.rs` whole-range sweep (inclusion-exclusion over hero cards); `tests/cross_check.rs` checks the sweep against the hero query.
