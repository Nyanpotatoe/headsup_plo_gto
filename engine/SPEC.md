# PLO4 Engine: Static Feature Table and Runtime Calculation Spec (v0.2)

Draft of 2026-12-05. v0.2 applies the review fixes listed in section 11. Implementation language: Rust (this directory). Scope: offline, PLO4 only, heads-up now, expandable to 6 players. Target: an exploitative engine that weighs current strength, future equity and payout.

## 0. How to read this spec

- Verified means checked by computation or by reading a primary source during this design. Estimate means reasoning that has not been benchmarked. Assumption means a design choice that needs validation.
- Rank encoding: ranks are 2..14 (A = 14). In straight windows the ace is a member of both A2345 and TJQKA (set membership, never numeric 1 vs 14). Cards are 0..51 with rank = card >> 2 (0..12 for 2..A) and suit = card & 3.
- Strength convention: this spec uses larger = stronger. Whatever evaluator is used, normalize to this once at the boundary (for Cactus-Kev-style tables, strength = 7463 - rank). The evaluator's own ordering convention was not verified here; check it.

## 1. Verified facts this spec relies on

- PLO4 starting hands: 270,725 concrete hands collapse to 16,432 suit-isomorphism classes. Pattern counts: rainbow 1,820; single-suited (2+1+1) 7,098; double-suited (2+2) 3,081; triple-suited (3+1) 3,718; monosuit 715. (Enumerated by canonicalizing over all 24 suit permutations.)
- Connectedness over the 715 four-distinct-rank sets: 4567, 5678, 6789, 789T, 89TJ tie at the maximum of 32 (C2+C3+C4 with equal weights). 3456 and 9TJQ score 31. Reference rows: 6789 = (C2 20, C3 10, C4 2) = 32; QJT3 = (10, 3, 0) = 13; QJ76 = 8; QJ65 = 7.
- Identity: with k_w = number of distinct hole ranks inside window w, C2 = sum C(k_w,2), C3 = sum C(k_w,3), C4 = sum C(k_w,4). Equal-weight C = sum (2^k - k - 1) = per-window weights 1 / 4 / 11 for k = 2 / 3 / 4.
- Exact flop-straight completion counts (flop makes a straight using exactly 2 hole cards; union over windows; card-copy weighted), over the 715 distinct-rank hands: correlation with C2 is r = 0.962 (Spearman 0.961); with equal-weight C it is r = 0.924 (Spearman 0.943); C3 alone 0.813; C4 alone 0.518. Reference counts: 6789 = 848, 4567 = 848, 89TJ = 848, 3456 = 784. Per-window flop combos: k=2 gives 64, k=3 gives 144, k=4 gives 216, i.e. ratio about 1 : 2.25 : 3.4.
- Libraries (read from their repositories): HenryRLee/PokerHandEvaluator (Apache-2.0) supports PLO4 natively; its README benchmark (2023, 2.6 GHz) lists random PLO4 evaluation at about 32 million hands/s (about 30 ns each) and 5-card at about 72-77 million/s; its README memory table (pmap) lists about 30.5 MB for the PLO4 library versus about 60 KB for pheval5. OMPEval is a Hold'em-only evaluator and equity calculator, so it is not usable here. AyaPoker (OMPEval-derived, Rust) supports Omaha but has no Omaha lookup tables and iterates 5-card combinations.

## 2. Architecture

| Layer | What | When computed | Ships as |
|---|---|---|---|
| A | Static preflop feature table (16,432 rows) | Offline, once | Binary file, about 1-2 MB uncompressed |
| B | Per-board structures (pair table, nut ranks, range queries) | Runtime, per board | Code plus a 5-card evaluator table (about 60 KB if pheval5/Cactus-Kev style) |
| C | Runout features (current strength, future equity distribution, category probabilities, blocker deltas) | Runtime | Code |
| D | Opponent model, payout and EV | Runtime | Separate spec (interfaces in section 8) |

Note: an earlier estimate of about 100-200 KB for layer A was for far fewer columns. The full column set below is 70 bytes per row, about 1.15 MB uncompressed (46 bytes per row for the static columns of 3.1-3.4); compression reduces this.

## 3. Layer A: static table, exact feature list

One row per suit-isomorphism class. Canonical form: for a hand of four (rank, suit) cards, take the minimum, over all 24 suit permutations p, of the sorted tuple of (rank, p(suit)). The class_id is the index of that canonical tuple in sorted order. Runtime lookup either re-canonicalizes (24 permutations of 4 cards, microseconds) or uses a precomputed u16 table over all 270,725 hands (about 541 KB).

### 3.1 Identity

| Column | Type | Definition |
|---|---|---|
| class_id | u16 | 0..16431 |
| canon_cards | 4 x u8 | canonical cards (rank 4 bits, suit 2 bits) |
| multiplicity | u16 | number of concrete hands in the class; must sum to 270,725 |

### 3.2 Rank structure and high-ness

| Column | Type | Definition |
|---|---|---|
| r1..r4 | 4 x u8 | the four card ranks sorted descending (2..14), duplicates kept |
| rank_pattern | u8 enum | 0 all distinct, 1 one pair, 2 two pair, 3 trips, 4 quads |
| n_distinct | u8 | 1..4 |
| dead_cards | u8 | 4 - n_distinct |
| pair_rank_hi, pair_rank_lo | 2 x u8 | paired ranks (hi, lo); 0 if none. Trips/quads: rank in pair_rank_hi |
| pair_improve_outs | u8 | sum over paired ranks of (4 - count held). One pair = 2, two pair = 4, trips = 1, quads = 0. Number of deck cards that improve a held pair to trips/quads |
| ace_count, king_count | 2 x u8 | cards held of those ranks (blocker counts) |
| n_broadway_cards | u8 | cards of rank T or higher |
| high_norm | f32 | mean over the 4 cards of (rank - 2) / 12, in [0, 1]. Placeholder scalar; see section 9 for calibration |

### 3.3 Connectedness (computed on the distinct-rank set R only)

Windows W: A2345, 23456, ..., 9TJQK, TJQKA (ten windows, ace in both ends). For each window, k_w = size of R intersect w.

| Column | Type | Definition |
|---|---|---|
| N2, N3, N4 | 3 x u8 | number of windows with exactly k_w = 2, 3, 4 (non-overlapping; this is the canonical encoding) |
| C2_routes | u8 | N2 + 3N3 + 6N4. Exact count of distinct (window, hole-rank-pair) straight routes under the exactly-two-hole-cards rule |
| maxk | u8 | maximum k_w over windows, 0..4 |
| conn_wtd | f32 | sum of phi(k) * N_k with provisional phi(2)=1, phi(3)=2.25, phi(4)=3.375 (copy-weighted flop ratio). Replace phi by regression (section 9) |
| nutwin_top | u8 | highest top-rank (5..14) among windows with k_w >= 3; 0 if none. Separates high straights from low ones (the metric is otherwise symmetric) |

Both the old summed form C = C2 + C3 + C4 and any alternative are derivable from N2, N3, N4; do not store C2/C3/C4 separately as independent features.

Unit tests (must pass): 6789 gives N=(2,2,2), C2_routes 20, conn_wtd = 2*1 + 2*2.25 + 2*3.375 = 13.25, nutwin_top 11. QJT3 gives C2_routes 10, nutwin_top 14. QJ76 gives C2_routes 8, nutwin_top 0. Duplicate ranks: 7789 must score identically to the three-rank set {7,8,9} (C2_routes 11), with dead_cards = 1. The pair-matrix diagonal must be 0, never "windows containing r".

### 3.4 Suit structure

Group cards by suit; keep groups of size >= 2; order groups by (size desc, top rank desc, second rank desc). fd1 is the first group, fd2 the second.

| Column | Type | Definition |
|---|---|---|
| suit_pattern | u8 enum | 0 rainbow, 1 single (2,1,1), 2 double (2,2), 3 triple (3,1), 4 mono |
| fd1_size | u8 | 0 if no group |
| fd1_r1 .. fd1_r4 | 4 x u8 | ranks in fd1, descending, 0-padded. fd1_r2 (second card) is what lets a downstream model separate AK-suited from A5-suited |
| fd2_size | u8 | 0 if none |
| fd2_r1, fd2_r2 | 2 x u8 | ranks in fd2 |
| nut_fd_count | u8 | number of groups (size >= 2) that contain an ace, 0..2 |
| fd_best_r1 | u8 | max fd1_r1/fd2_r1, 0 if no group |

### 3.5 Offline-computed statistical columns

All computed with a fixed RNG seed and recorded in a manifest. Estimates of cost are from the library benchmarks above and are not measured.

| Column | Type | Definition |
|---|---|---|
| eq_random_hu | u16 (x65535) | all-in preflop equity vs one uniformly random PLO4 hand over all runouts; ties count 0.5 |
| eq_vs_T05, T10, T20, T35, T50, T75 | 6 x u16 | equity vs the top X% of combos, where combos are ranked by eq_random_hu (multiplicity-weighted). Self-referential by design. (T100 is eq_random_hu itself and is not stored) |
| p_nuts_river | u16 | probability that at showdown on a random 5-card board (from the 48 cards not held), hero ties or beats every possible opponent 4-card hand from the remaining 43 cards |
| p_nuts_by_cat[4] | 4 x u16 | split of p_nuts_river by hero's category at showdown: straight, flush, full house or better, trips or lower. Sums to p_nuts_river |

As built (M4, 2026-12-07); the two paragraphs marked "Superseded" below are the original reasoning.

- Boards: board k is `rng::board(seed, k)`; all statistics are pooled over boards and over every concrete hand of a class (members of a class are equally likely by symmetry, so pooling is unbiased).
- eq_random_hu and tiers: per board, the whole-range sweep (4.3) gives every hand's exact equity against the full opponent range on that board; class value = sum of won / sum of live opponent weight. Tier ranges rank classes by unrounded eq_random_hu (ties by class_id) and take hands until X of 270,725; the boundary class gets a fractional weight on every member so the range holds exactly X. The tiers use the same boards as eq_random_hu.
- p_nuts_river: per board, every hand clear of it is scored against `Nuts::best_avoiding(hand)` (4.2); the category split uses hero's strength band, and its quantized entries are adjusted by largest-remainder rounding to sum exactly to the quantized p_nuts_river.
- Standard error: board k is in batch k mod 20; SE = sample std of the 20 batch estimates / sqrt(20). Results do not depend on thread count.
- Manifest fields: schema_version, byte_order, rows, row_bytes, static_bytes, seed, git_commit, sample_counts (equity_boards, nuts_boards, batches), checksum_fnv1a64, columns (name, type, count, scale), accuracy (se_max, se_p99, se_mean per statistical column; none for p_nuts_by_cat).
- Measured (seed 1, 400,000 equity boards, 100,000 nuts boards): max SE 0.077 pp (eq_random_hu), 0.085-0.099 pp (tiers), 0.125 pp (p_nuts_river). Both SPEC targets are met. Weighted mean of eq_random_hu: 0.50000.

Superseded: Sampling accuracy rule of thumb (estimate): standard error about 0.5/sqrt(n). 250,000 samples gives about 0.1% on equities; 20,000 boards gives about 0.35% on probabilities.

Superseded: Efficient way to build p_nuts_river (see 4.1 and 4.3): share each sampled board across all hero classes. For a board, build the pair table once, sort its pairs by strength descending once, and for each hero hand not conflicting with the board, scan down the sorted list to the first pair that touches none of hero's cards (that is the best opponent pair), then compare to hero's strength (max of 6 pair lookups). Hero removal matters: the best pair among all pairs can use a hero card that the opponent cannot hold.

## 4. Layer B: per-board runtime structures

### 4.1 Pair table

For a complete 5-card board, PT[pair] = the best 5-card strength using both cards of the pair plus 3 of the 5 board cards (10 triples). Only pairs not touching the board matter: 47 choose 2 = 1,081 pairs x 10 triples = 10,810 five-card evaluations per board. (An earlier figure of about 13k used 1,326 pairs and ignored board removal; 10,810 is correct.)

Omaha strength of a 4-card hand = max over its 6 hole pairs of PT[pair]. Optional incremental build: PT(B5) from the turn board B4 reuses the 4 triples of B4 and adds the 6 triples containing the river card, so only 6 of 10 triples need new evaluation (estimate: about 40% saving).

Correctness test (required): on at least 1,000,000 random (hand, board) pairs, PT-based strength must equal the brute-force 60-combination evaluation, and must produce the same win/tie/loss as the PLO4 evaluator from HenryRLee/PokerHandEvaluator.

### 4.2 Nuts and nut rank

nut_strength(board, dead_cards) = max over pairs from the remaining deck (excluding board and hero cards) of PT[pair]. Any pair can be extended to a legal 4-card hand, so the best possible hand equals the best pair. Hero is the nuts iff hero_strength >= nut_strength.

### 4.3 Range query

Given opponent weights w over 4-card hands (default uniform), for a specific hero hand make one pass over opponent hands with nonzero weight that avoid board and hero cards, computing 6 lookups each, accumulating weight below / equal / above hero strength. No sort needed. O(range size). Iterating only nonzero-weight hands matters because real ranges are narrow.

For sweeps over many hero hands (whole-range equity), `sweep.rs` is exact, by inclusion-exclusion. The opponent weight compatible with hero hand H (no shared card) over any opponent set A is the sum over subsets S of H of (-1)^|S| x weight(hands of A containing all of S): 16 terms (total, 4 cards, 6 pairs, 4 triples, the hand itself). Keep accumulators per card, pair, triple and total in f64. Per board: compute every live hand's strength from the pair table, counting-sort by strength, then walk the levels upwards; at each level query every hero hand (weight strictly below), insert every opponent hand (15 accumulator updates), query again (at or below; tied = difference). After the last level the same query gives each hero hand's total. Cost is O(live hands x 30) per board, independent of the number of hero hands, with no approximation.

## 5. Layer C: runout features

Inputs: hero 4 cards H; board B with 3, 4 or 5 cards; opponent weights w; (later) stacks, pot.

A runout rho completes B to 5 cards from the remaining deck: 990 on the flop, 44 on the turn, 1 on the river. Per rho, build PT, then:

- s_H(rho): hero strength; cat_H(rho): category (high card, pair, two pair, trips, straight, flush, full house, quads, straight flush).
- win(rho): (weight below + 0.5 x weight tied) / total weight, over opponent hands avoiding board, runout and hero cards.
- is_nuts(rho): per section 4.2.

Runout weighting: let W(rho) be the total opponent weight over hands avoiding board, runout and hero cards. Each runout blocks a different part of a weighted range, so every aggregate over runouts weights rho by W(rho). This makes eq_now equal to pooled equity over all (opponent hand, runout) pairs; an unweighted mean of win(rho) is biased.

### 5.1 Output features (per hero hand, board, opponent range)

| Feature | Definition |
|---|---|
| eq_now | W-weighted mean of win(rho): equity vs the range. See "Runout weighting" above |
| eq_dist | deciles (p10..p90) and variance of win(rho) across runouts, each runout weighted by W(rho) |
| p_nuts | W-weighted mean of is_nuts(rho) |
| p_cat[c] | W-weighted fraction of runouts where cat_H = c. This is postflop connectedness (straight), suitedness (flush), and pair improvement (trips, full house, quads) in one mechanism |
| eq_given_cat[c] | W-weighted mean of win(rho) conditional on cat_H = c. Separates a draw that makes the nuts from one that makes a dominated hand |
| p_nuts_by_cat[c] | nuts probability split by category |
| cur_strength_pct | flop and turn only. Hero's current made hand, best 5-card hand using exactly 2 hole cards and 3 of the current board cards (flop: 6 combos; turn: 24), against the opponent range evaluated the same way. Weighted percentile with ties 0.5. This is the "current strength" component |
| n_outs_nut, n_outs_strong | turn only. River cards giving is_nuts, or win >= threshold (default 0.9; parameter) |
| blocker_delta_eq | eq_now computed with hero card removal minus eq_now computed without removal (opponent weights not zeroed for hero's cards). Both accumulators come from the same pass. This is the exact blocker effect on equity |

The pair/set discount is exact here: the remaining deck is used, so a held pocket pair leaves 2 copies, held trips leave 1, held quads leave 0. No static approximation is needed in layers B-C.

Cost (estimates, not benchmarked): turn, 44 runouts, is cheap. Flop is the hot spot: 990 x 10,810 = about 10.7 million 5-card evaluations (about 0.14 s at 77 M/s) just for pair tables, plus range passes. The range pass, not the pair tables, dominates: against a uniform range one hero hand needs 123,410 opponent hands x 6 lookups x 990 runouts = about 733 million lookups. Measured timings are in README.md. Recommend sampling 128-256 stratified runouts on the flop, exact enumeration on turn and river, and using the incremental pair-table build.

### 5.2 As built (`runout.rs`)

- `features(eval, hero, board, weights, opts)` evaluates every runout (flop 990, turn 44, river 1) or, on the flop with `flop_runouts = Some(n)`, n systematic runouts: n evenly spaced indices (`offset + j*990/n`, offset = seed mod 990) into the lexicographic (turn, river) list. Each runout is one pass over the nonzero-weight hands clear of the board and runout. Results are aggregated in runout order, so output is bit-identical for any thread count.
- Blocker tally: the same pass also accumulates hands that overlap hero (they still avoid board and runout). `blocker_delta_eq` = eq_now minus that no-removal equity; exactly 0 when no range hand shares a card with hero.
- Runouts with W(rho) = 0 carry no weight: they are left out of the deciles and variance, and count as no out. If the total weight is 0, all probabilities are 0.
- `eq_given_cat[c]` is `None` exactly when category c has zero total weight. Deciles: the smallest win(rho) whose cumulative W-weight reaches q of the total.
- `cur_strength_pct` uses a pair table on the 3 or 4 current cards (best 2+3 of the board so far), opponents clear of hero. Turn outs use `strong_threshold` on win(rho) and `is_nuts` with hero removal.
- Timings, 8 threads, other jobs running (noisy). Hero AsAhKdQd, flop Jh7h4d: uniform range flop sampled 256 about 250 ms (1 thread) / 80 ms (8), flop exact about 900 ms / 150 ms, turn 50 ms / 30 ms, river 10 ms; narrow range (5%) flop 256 about 58 ms / 20 ms, exact 170 ms / 40-65 ms, turn 11-15 ms, river 3-6 ms. Sampled-256 eq_now differed from exact by about 1 pp in that spot (0.5718 vs 0.5616); use exact when the flop figure must be tight.

## 6. Multiway (up to 6 players)

The table in layer A is hero-only and independent of player count. For N opponents, conditioned on a runout, the pair table and strengths are shared (board-only); each opponent has their own weight vector. Approximation (assumption): treat opponents as independent. With hero's per-opponent probabilities win_i and tie_i, expand the product over i of (win_i + tie_i x z); if c_k is the coefficient of z^k, hero's expected pot share is the sum over k of c_k / (k + 1). This ignores card removal between opponents. Required validation: compare against joint Monte Carlo on 3-way and 6-way spots; propose acceptance if absolute error stays under 0.5 percentage points on average, and report the worst cases. Nut-ness matters more multiway, and p_nuts already captures it.

## 7. What is deliberately not in the static table

| Effect | Static table | Computed later |
|---|---|---|
| Set potential with trips/pairs | pair_improve_outs | exact via remaining deck (layer C) |
| Pair blockers on opponent range | ace_count, king_count | exact via card removal (blocker_delta_eq) |
| Nut flush draw present | nut_fd_count, fd_best_r1 | yes |
| AKs vs A5s payoff difference | fd1_r2 only | layer D, needs an opponent model |
| Equity realization, position, SPR | none | layer D |

The AKs-vs-A5s direction is a hypothesis, not a rule: it depends on how the opponent treats second-best flushes (a cautious opponent folds K-high flushes to bets). Do not hardcode it.

## 8. Layer D interfaces

The full layer D spec (opponent model, game tree, best response, preflop depth limit, interfaces) is in [SPEC_D.md](SPEC_D.md); the notes below are the original sketch and SPEC_D.md supersedes them where they differ.

- OpponentModel.p_action(opp_hand_features, board, street, node, stack_ratio) returns probabilities over fold/call/raise.
- Range update: w(h) <- w(h) x p_action(action | h, context), renormalize.
- Payout given a hit: sum over opponent hands and runouts of the model's call/raise amounts, with hero removal applied. Output the distribution of chips won conditional on hero improving, not only the mean.
- Equity realization R by hand class, position and SPR is to be calibrated by simulation against scripted archetypes. No real action data source currently exists; any population priors are assumptions and must be labeled as such in code. Keep a baseline policy blended by data confidence and cap deviation from it until a read is statistically supported.

## 9. Known risks and open calibration items

- phi(k) weights are provisional (copy-weighted flop ratios). Fit by regression of N2, N3, N4 against exact flop and river straight-completion rates over all rank sets, then against equity.
- high_norm is a placeholder. Option: replace by the fitted prediction of eq_random_hu from rank-only features, kept separate from the raw features.
- Evaluator conventions (strength ordering, suit encoding) of the chosen library are unverified. The PLO4 library's runtime memory is about 30.5 MB per its README (pmap, not necessarily binary size), so prefer the pair-table approach on a 5-card evaluator if app size matters.
- All timings in this document are estimates from README benchmarks on other hardware and must be measured.
- Multiway product approximation needs the validation in section 6.
- Opponent model priors are assumptions until validated against real or simulated play.
- Intrinsic scores are not equity. Validate separately against eq_random_hu, then against solver or simulation values.

## 10. Work breakdown and acceptance tests

| # | Deliverable | Acceptance |
|---|---|---|
| M0 | Canonicalizer and class enumeration | 16,432 classes; pattern counts 1,820 / 7,098 / 3,081 / 3,718 / 715; multiplicities sum to 270,725 |
| M1 | Static rank, pair, suit and connectedness columns | All unit tests in 3.3; 715-set max of 32 with the five-way tie; flop-completion correlation reproduced (r about 0.96 for C2_routes) |
| M2 | 5-card evaluator wrapper, strength normalization, pair-table builder | 1M random hands match brute force 60-combo evaluation and PLO4 evaluator on win/tie/loss |
| M3 | Nuts and range query (hero-specific pass, sweep mode) | Matches brute-force nut search on 10,000 random boards; hero-removal behavior tested |
| M4 | Offline statistical columns (eq_random_hu, tiers, p_nuts*) with shared-board builder | SE targets in 3.5; manifest records seed, sample counts, version |
| M5 | Runout feature module and blocker_delta_eq | Turn/river exact; flop sampled; deterministic under fixed seed; timings measured and reported |
| M6 | Multiway extension (product approximation) | Validation in section 6 |
| M7 | Layer D spec and implementation | Separate review; scripted-archetype harness finds known leaks |

File format: little-endian binary with a JSON manifest (schema version, column list with types and scales, seed, sample counts, checksum). Version the schema; never change column meaning without bumping it.

## 11. Changes from v0.1

- 5 / 5.1: aggregates over runouts are weighted by live opponent weight.
- 5: flop cost restated; the range pass dominates.
- 3.5: eq_vs_T100 removed (same quantity as eq_random_hu).
- 2: row size corrected.
- 3.3: conn_wtd formula typography fixed.
- 6: tie sharing defined.
