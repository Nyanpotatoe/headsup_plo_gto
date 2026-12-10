# PLO4 Engine: Layer D, Decision Engine Spec (v0.1)

Draft of 2026-12-08. This is the separate spec that SPEC.md section 8 points to. It is written so that the builders of the opponent model, the tree and best response, the profile UI, the app wiring and the harness can work against frozen interfaces (section 7). The user reviews it before the build starts.

## 0. Decisions, scope, conventions

Decided with the user (2026-12-08), not reopened here:

- **EV method: best response (BR).** Hero's decision at a node is the highest-EV action against a fixed opponent policy, found by walking the bet tree. Hero plays a pure strategy (argmax per hand); exact ties split evenly.
- **Opponent model: archetypes plus sliders.** Presets nit, TAG, LAG, calling station, maniac; each is a flat set of named parameters (section 2). No real data exists: every default is an assumption.
- **App wiring: replace the mock on desktop.** Study and Practice read layer D through the existing `SolutionProvider` contract in the desktop app; the browser keeps the mock. One opponent profile and one exploiting seat are active at a time.
- **Heads-up only.** No M6.

Decided with the user after the pilot (2026-12-09):

- **Turn is exact.** All 48 rivers, no sampling, accepting about a minute per turn node (section 3.6). The river lookahead below the turn uses the reduced tree (0.22 bb per-hand error, half the time of the app tree).
- **Opponent-node EVs are lazy.** The opponent's frequencies are returned first; pass 2 (section 3.5) runs afterwards and its EVs fill in when done.
- **Approximate results are marked.** Nodes with `quality` other than exact show an "approximate" label with `se_root`; at nodes with sampled or depth-limited values the UI shows EVs for groups (matrix cells, categories, table groups) and hides single-hand EVs.
- **Hero's reach along a path.** At a hero action on the path, hero's reach after it is narrowed to the hands whose best response takes the action (`reach' = reach * [BR choice of h == action]`, ties split as the best response splits them). Only if that leaves zero total reach (no hand of hero's range takes the action under best response: a true deviation) the range carries forward instead: `reach' = reach before the action`, for every hand. Practice may pin one hand (`pin_hand`): at every hero action on the path the pinned hand keeps its pre-action reach even if best response would drop it, so the hero's real hand can still be graded after a mistake; Study never pins. A pin changes only the reach columns of the queried street, not any value, so it is part of that street's cache key and the earlier streets stay shared. The opponent's reach is unaffected. `evaluate_fixed` is unchanged.
- **Depth-limited leaves are uncapped** (2026-12-10): leaf value `pot * R * eq - invested`, so `R` above 1 can credit a hand with winning more than the pot against an exploitable opponent. The extra value comes from the opponent model, not data.
- **Preset defaults are frozen** as in section 2.2 (labeled assumptions) and `R` is calibrated once against them. Changing a default means re-running the calibration.

Words and conventions used throughout:

- **Hero** is the exploiting seat (pure BR). **Opponent** is the other seat, played by the model. The user picks the exploiting seat (`SB` or `BB`); the profile describes the opponent.
- Hands are the 270,725 combos in colexicographic order, `canon::hand_index` (same ids as `src/solutions/combos.ts`). Cards are `rank * 4 + suit`, rank 0 (deuce) to 12 (ace), suits in the order c, d, h, s. Vectors indexed by hand have exactly `HANDS = 270,725` entries.
- Chips are big blinds. Chip values are rounded to 0.01 after every operation, exactly as the TS tree does.
- **EV** of a hand at a node is the expected final profit of the whole hand, in bb, measured from the start of the hand (blinds and earlier bets included), given that the hand has reached the node. Hand-level, per action, all in the same units, so differences between actions are EV losses.
- **Reach** of a player at a node: the probability that player gets to the node holding a given hand, the product of that player's own action probabilities along the path (0 for card-removed hands). It is not normalised across hands.
- Labels. **Measured** means produced by `pilot_br` on the development machine (Intel Core Ultra 7 355, 8 threads, release build, 2026-12-08). **Assumption** means a design choice or a number nobody has validated. **Estimate** means reasoning without a measurement.

## 1. Game tree in Rust

### 1.1 Source of truth

The TS tree (`src/solutions/tree.ts`, `actions.ts`, `spots.ts`) defines the game. The Rust tree is a line-by-line port in `engine/src/decide/tree.rs`; it does not reinterpret the rules. The rules that matter, in the order a port gets them wrong:

1. **Spot** `hu-100`: stack 100 bb, SB 0.5, BB 1. Sizing: preflop raise fractions `[1]` (pot), at most 4 preflop raises; postflop bet fractions `[0.33, 0.66, 1]`, raise fractions `[1]`, at most 3 postflop raises per street.
2. **Root**: preflop, pot 1.5, stacks `{SB 99.5, BB 99}`, committed `{SB 0.5, BB 1}`, SB (the button) to act. Postflop the BB acts first.
3. **Passive actions**: facing a bet, `f` (fold) and `c` (call, amount `mine + min(toCall, stack)`); otherwise `x` (check). They come first in the action list, then aggressive actions by increasing size.
4. **Aggressive actions** exist only if the actor's stack exceeds the amount to call and the opponent has chips behind, and the raise cap is not reached. Cap: preflop, at least `maxPreflopRaises` aggressive actions (ids `r..`, `allin`) already on the street; postflop, only when facing a bet: aggressive actions on the street minus one (the opening bet is not a raise) at least `maxPostflopRaises`.
5. **Sizing**: `amount = round2(mine + toCall + frac * (pot + toCall))`; an opening postflop bet is at least `bb`. If `amount - mine >= 0.9 * stack` the action becomes all-in with `amount = round2(mine + stack)`. An aggressive action whose amount equals one already in the list is dropped (this is how a small stack collapses several sizes into one all-in). Ids: `b<pct>` for bets, `r<pct>` for raises (preflop raises and postflop raises over a bet), `allin`; `pct = round(frac * 100)`; `pot` is the total in the middle including the current street's commitments.
6. **Street closing**: a check or call ends the street unless it is the first action of the street (a limp, or the opening check). `closeStreet` zeroes the street commitments; after the river it is a showdown.
7. **Dealing**: after a street closes the node awaits a board step `board:<cards>` (3 cards on the flop, 1 on the turn and river). If either player is all-in the street is closed again at once, so the board runs out through `board:` steps with no actions. Postflop `toAct` is BB after a deal.
8. **Fold** is terminal with the other player as winner.

`label` fields are UI text and are not ported. `sizeFrac` is ported and compared.

### 1.2 Rust shape

The types live in `engine/src/decide/mod.rs` (section 7.1) and the logic in `tree.rs`:

```rust
pub fn spot(id: &str) -> Result<SpotConfig, String>;                       // "hu-100"
pub fn root_node(spot: &SpotConfig) -> NodeState;
pub fn apply_step(spot: &SpotConfig, node: &NodeState, step: &str) -> Result<NodeState, String>;
pub fn node_at(spot: &SpotConfig, path: &[String]) -> Result<NodeState, String>;
pub fn legal_actions(spot: &SpotConfig, node: &NodeState) -> Vec<Action>;
```

`apply_step` takes an action id or a `board:` step exactly as the TS `applyStep`; the path of a node is the list of steps from the root, board steps included. The best response never builds `NodeState` per tree node in its hot loop beyond what it needs: it walks the same transition function (a leaner internal state is allowed if the fixture test below passes through the public functions).

### 1.3 Cross-check against the TS tree

- `scripts/tree-vectors.ts` writes `engine/data/tree_vectors.json` using the TS tree. Format: `{ "spots": [<SpotConfig>...], "vectors": [ { "spot": <spot id>, "path": [step...], "node": { street, board: [card...], pot, stacks: [sb, bb], committed: [sb, bb], toAct: "SB"|"BB"|null, awaitingBoard, terminal: null | {kind:"fold", winner} | {kind:"showdown"}, actions: [{id, kind, amount, sizeFrac?}...] } } ] }`. Boards in `board:` steps use the TS card strings; Rust parses them. `spots` holds `hu-100` plus test-only configs (stacks 40, 15 and 8 bb with the same sizing, ids `test-40`, `test-15`, `test-8`) that exist only in the fixture; the Rust test builds each `SpotConfig` from its fixture record.
- Coverage: a few hundred paths. Seeded random walks over the whole tree (each step uniform over legal actions, boards drawn from a fixed seed), plus listed edge cases: every preflop line to the raise cap and to all-in; limp then check; min-bet clamp; raise that becomes all-in by the 0.9 rule; sizes that collapse to one all-in on short stacks (the test spots); the postflop raise cap; a board run-out after an all-in on each street; showdown after the river; fold on each street.
- A Rust test replays every path with `node_at` and asserts equality of every field (amounts compared exactly: both sides use IEEE doubles and the same rounding). It also asserts that the fixture's `hu-100` record equals the Rust constant, so a stale fixture fails. The fixture is committed and regenerated by one npm script.
- If the TS tree changes, the fixture must be regenerated and the Rust port updated in the same change. This is the only coupling between the two trees.

## 2. Opponent model

### 2.1 Shape

The model maps what the opponent holds and sees to probabilities over the node's legal actions: `policy(hand, node) -> p(a)`. It is a pure function of the profile, the node and the opponent's current range; it never looks at hero's cards. It has three parts: preflop ranges by ranking (2.2), per-board hand buckets (2.3), the postflop rules (2.4). All parameters are **assumptions**: nothing here comes from real play, and the sliders exist so the user can set them to what they believe.

### 2.2 Parameters and defaults (all assumptions)

One flat profile of 32 parameters. A *share* is a fraction of the opponent's current range weight (or of all hands, preflop) in [0, 1].

| # | Parameter | Group | Range | Nit | TAG | LAG | Calling station | Maniac |
|---|---|---|---|---|---|---|---|---|
| 0 | `pre_open` | preflop | 0 to 1 | 0.55 | 0.8 | 1 | 0.6 | 1 |
| 1 | `pre_limp` | preflop | 0 to 1 | 0 | 0 | 0 | 0.4 | 0 |
| 2 | `pre_vs_limp_raise` | preflop | 0 to 1 | 0.2 | 0.45 | 0.6 | 0.1 | 0.75 |
| 3 | `pre_defend` | preflop | 0 to 1 | 0.45 | 0.65 | 0.8 | 0.85 | 0.9 |
| 4 | `pre_3bet` | preflop | 0 to 1 | 0.08 | 0.14 | 0.25 | 0.05 | 0.4 |
| 5 | `pre_cont_3bet` | preflop | 0 to 1 | 0.12 | 0.3 | 0.45 | 0.5 | 0.6 |
| 6 | `pre_4bet` | preflop | 0 to 1 | 0.04 | 0.07 | 0.12 | 0.03 | 0.25 |
| 7 | `pre_cont_4bet` | preflop | 0 to 1 | 0.06 | 0.14 | 0.22 | 0.3 | 0.4 |
| 8 | `pre_5bet` | preflop | 0 to 1 | 0.02 | 0.035 | 0.06 | 0.02 | 0.15 |
| 9 | `pre_cont_5bet` | preflop | 0 to 1 | 0.03 | 0.07 | 0.12 | 0.2 | 0.3 |
| 10 | `flop_value_bet` | flop | 0 to 1 | 0.25 | 0.4 | 0.45 | 0.12 | 0.55 |
| 11 | `flop_bluff_bet` | flop | 0 to 1 | 0.04 | 0.15 | 0.28 | 0.02 | 0.45 |
| 12 | `flop_check_raise` | flop | 0 to 1 | 0.04 | 0.08 | 0.15 | 0.02 | 0.25 |
| 13 | `flop_raise_vs_bet` | flop | 0 to 1 | 0.04 | 0.08 | 0.14 | 0.02 | 0.28 |
| 14 | `flop_fold_to_bet` | flop | 0 to 1 | 0.55 | 0.4 | 0.3 | 0.12 | 0.2 |
| 15 | `flop_fold_to_raise` | flop | 0 to 1 | 0.7 | 0.55 | 0.4 | 0.25 | 0.3 |
| 16 | `turn_value_bet` | turn | 0 to 1 | 0.22 | 0.35 | 0.4 | 0.1 | 0.5 |
| 17 | `turn_bluff_bet` | turn | 0 to 1 | 0.03 | 0.12 | 0.25 | 0.02 | 0.4 |
| 18 | `turn_check_raise` | turn | 0 to 1 | 0.05 | 0.08 | 0.14 | 0.02 | 0.22 |
| 19 | `turn_raise_vs_bet` | turn | 0 to 1 | 0.04 | 0.08 | 0.13 | 0.02 | 0.25 |
| 20 | `turn_fold_to_bet` | turn | 0 to 1 | 0.6 | 0.45 | 0.35 | 0.15 | 0.22 |
| 21 | `turn_fold_to_raise` | turn | 0 to 1 | 0.75 | 0.6 | 0.45 | 0.3 | 0.3 |
| 22 | `river_value_bet` | river | 0 to 1 | 0.18 | 0.3 | 0.35 | 0.08 | 0.45 |
| 23 | `river_bluff_bet` | river | 0 to 1 | 0.02 | 0.1 | 0.2 | 0.01 | 0.35 |
| 24 | `river_check_raise` | river | 0 to 1 | 0.05 | 0.07 | 0.12 | 0.02 | 0.2 |
| 25 | `river_raise_vs_bet` | river | 0 to 1 | 0.04 | 0.07 | 0.12 | 0.02 | 0.22 |
| 26 | `river_fold_to_bet` | river | 0 to 1 | 0.65 | 0.5 | 0.4 | 0.18 | 0.25 |
| 27 | `river_fold_to_raise` | river | 0 to 1 | 0.8 | 0.65 | 0.5 | 0.35 | 0.3 |
| 28 | `size_sens` | general | 0 to 2 | 1 | 0.8 | 0.6 | 0.3 | 0.4 |
| 29 | `size_bias` | general | -1 to 1 | -0.5 | 0 | 0.3 | 0 | 0.7 |
| 30 | `reraise` | general | 0 to 1 | 0.03 | 0.05 | 0.1 | 0.01 | 0.2 |
| 31 | `commit_spr` | general | 0 to 3 | 1 | 1 | 1 | 1.5 | 0.5 |

How to read the defaults: they were chosen so that the five types differ in the obvious directions (nit tight and foldy, station loose and sticky, maniac loose and aggressive), not to match any population. In heads-up PLO real players are looser than a 6-max nit; the nit is "tight for heads-up". Every number is a placeholder for the user's own read. They are loaded from `engine/data/profiles.json`, which must equal this table (the TS preset table of section 7.3 is tested against it).

### 2.2.1 Preflop policy

Hands are ranked by layer A `eq_random_hu` (the ranking behind `Engine::top_range`, class ties by class id). `top(f)` is the weight vector of the top share `f` of all combos with a fractional weight on the boundary class, exactly as `top_range`. To avoid recomputing it per node, the ranking is stored per hand as the cumulative share interval `[lo, hi]` of its class, so `top(f)(h) = clamp((f - lo) / (hi - lo), 0, 1)`.

A **band** `[a, b]` is `top(b) - top(a)`. The opponent's choices are nested bands: at each decision it acts with the top of its range, and what it does lower down is fold. By raise level `L` (the number of raises made so far on the street, a limp is not a raise):

| Decision | Continue share `c` | Re-raise share `r` (inside `c`) |
|---|---|---|
| SB, first to act | `pre_open + pre_limp` | raise: top `pre_open`; limp: the next `pre_limp` |
| BB facing a limp | check otherwise | raise: top `pre_vs_limp_raise` |
| BB facing an open (L = 1) | `pre_defend` | `pre_3bet` |
| SB facing a 3-bet (L = 2), or a BB raise over a limp | `pre_cont_3bet` | `pre_4bet` |
| BB facing a 4-bet (L = 3) | `pre_cont_4bet` | `pre_5bet` (all-in) |
| SB facing a 5-bet (L = 4) | `pre_cont_5bet` | none |

For a hand with ranking position inside `r` the opponent re-raises, inside `c` but not `r` it calls, otherwise folds (fractional on boundaries). If a re-raise is not legal (cap, all-in) the re-raise band calls. If several raise sizes are legal (they are not in `hu-100`: one pot-size raise) the hand picks among them by `size_bias` (2.2.2). Shares are clamped so `r <= c`.

Because the bands are nested on one ranking, the opponent's reach vector after any preflop line is `top(b) - top(a)` on a single interval of the ranking (times fractional boundaries). Section 4 uses that.

### 2.2.2 Bet size choice

When the opponent bets or raises and several sizes are legal (postflop: 33%, 66%, pot, all-in when a size collapses), the sizes in increasing order get weights `1 + size_bias * (2 i / (n - 1) - 1)` for `i = 0..n-1` (never negative because `|size_bias| <= 1`; with one size the weight is 1), normalised. `size_bias = 0` is uniform. The choice does not depend on the hand (assumption: a deliberately weak model of sizing; a hand-dependent rule can be added later behind the same parameter).

### 2.3 Hand bucketing on a board

For every one of the 270,725 hands the model needs, on a board (3, 4 or 5 cards):

- `strength_pct` in [0, 1]: the weighted percentile of the hand's made-hand strength inside the opponent's *current* range (0 weakest, 1 strongest, ties at their midpoint). Strength is the best five-card hand using exactly two hole cards and the current board cards (the pair table of `pairtable::build` on 3, 4 or 5 cards, `omaha_strength`; the same definition as `cur_strength_pct` in SPEC 5.1). Hands that share a card with the board have weight 0.
- `draw` in [0, 1], flop and turn only (0 on the river): `draw = min(1, outs / unseen)`, where `outs` is the number of unseen cards after which the hand makes a straight or a flush using exactly two hole cards that it does not have now. Cheap exact count: straight completions depend only on ranks, so for each of the 91 unordered rank pairs precompute the 13-bit mask of ranks that complete a straight with the board (91 pairs x 13 ranks x 10 windows, a few thousand operations per board); a hand ORs the masks of its six hole pairs, then counts remaining copies of each completing rank (4 minus copies on the board and in the hand); flush outs are the unseen cards of a suit in which the hand holds at least two cards and the board has the number that makes five-card flushes possible after the card (board count 2 on the flop, 3 on the turn, with the hand holding two of the suit and not yet a flush); a card that completes both is counted once. The nut-ness of the draw is ignored (assumption).
- Costs (estimates, to be measured by `bench_bucket`): per board 10-15 ms single-thread (strengths of the ~178k live hands, one counting sort, the draw masks); per node 1-3 ms (a cumulative pass over the cached strength order with the node's reach, then the policy fill). The per-board part is cached per board; the per-node part is recomputed because the opponent's range narrows along the path.

Interface: `BoardBuckets::new(eval, board)` does the per-board part; `percentiles(reach, out)` the per-node part (section 7.1).

### 2.4 Postflop policy

The policy returns, for every hand and every legal action, a probability; they sum to 1 per hand. Let `s = strength_pct`, `d = draw`. All "top share" selections are by cumulative weight of the opponent's current reach with a fractional boundary (exactly the preflop rule), so a share `x` means `x` of the range weight, not of the hands. Parameters belong to the street of the node (`flop_*`, `turn_*`, `river_*`).

**Checked to (no bet to face):**

1. *Value bets*: the top `value_bet` share by `s` bets.
2. *Bluffs*: among the others, ranked by `0.6 d + 0.4 (1 - s)` (draws first, then the weakest hands), the top `bluff_bet` share of the whole range weight bets. On the river `d = 0`, so the weakest hands bluff.
3. Bet hands choose a size by 2.2.2; if no bet is legal they check. Everyone else checks.

**Facing a bet** of fraction `f = toCall / (pot - toCall)` (bet over the pot before it):

1. *Raise*: the top share by `s + 0.5 d` raises: `check_raise` if the opponent checked earlier on this street, else `raise_vs_bet`. If no raise is legal they call.
2. *Fold*: of the rest, the bottom share by `s + 0.5 d` folds. The share is `min(0.98, fold_to_bet * (odds(f) / (1/3))^size_sens)` where `odds(f) = f / (1 + 2 f)` is the equity the call needs (so a pot-size bet, `odds = 1/3`, folds exactly `fold_to_bet`, and `size_sens = 0` ignores the size). If the call leaves at most `commit_spr` pots behind (stack after calling over the pot after calling) the share is halved. The fold share is reduced if raise plus fold would exceed 1.
3. Everyone else calls. An all-in bet is a bet with `f = stack / pot`; the same rule applies.

**Facing a raise** (the opponent bet or raised and hero raised, or the opponent raised over a limp): fold the bottom `fold_to_raise` share by `s + 0.5 d`; re-raise the top `reraise` share if a re-raise is legal (else call); the rest call. The commitment halving applies to the fold share.

The rules are monotone in strength (a stronger hand never folds when a weaker one calls, except that draws are scored with `0.5 d` extra, which its unit test states explicitly) and, by construction, a calling station (`fold_to_bet` 0.12-0.18) folds less than a nit (0.55-0.65) at every street.

### 2.5 Range update and the profile hash

- **Range update**: along a path, `w(h) <- w(h) * p(action | h)` for the acting player; a dealt card sets to 0 the weight of every hand containing it. The update does not renormalise: reach stays a probability (section 0), and the best response of section 3 works on unnormalised vectors. Callers that want a normalised range divide by the total.
- **Profile hash**: FNV-1a 64 over the ASCII bytes `hupl-profile-v1`, then each parameter's `f32` bits as little-endian bytes, in table order, with `-0.0` mapped to `0.0`. Stable across runs and platforms; part of the cache key of section 5.
- **Validation** at the API boundary: exactly 32 finite values, each inside its table range. Shares that would be inconsistent (`pre_3bet > pre_defend`, `open + limp > 1`) are clamped by the policy, not rejected.

## 3. Vectorised best response

### 3.1 What one pass computes

Fix a node `N` on board `B`, hero's hand `h` and an opponent hand `o`; they are *compatible* if they share no card with each other or with `B`. Let `r_N(o)` be the opponent's reach at `N` (2.5). For every hero hand at once the pass computes

- `cfv_N(h) = sum over compatible o of r_N(o) * V_N(h, o)`, where `V_N` is hero's expected final profit (bb, from the start of the hand) when both continue from `N`, hero playing its best response and the opponent its policy, averaged over the unseen cards compatible with `h`, `o`, `B`;
- `live_N(h) = sum over compatible o of r_N(o)`, from which the EV of hand `h` at `N` is `EV_N(h) = cfv_N(h) / live_N(h)`.

The recursion needs only `cfv`; `live` is computed once at the root of the pass (and at any node that outputs EVs). `cfv` is stored as `f64` per hand during the pass and written as `f32` in outputs.

### 3.2 Recursion

| Node | Rule |
|---|---|
| Hero decision | `cfv_N(h) = max over actions a of cfv_{N.a}(h)`; all children share the opponent reach `r_N`. The chosen action per hand is `argmax` (pure); ties within `1e-6` bb split evenly. |
| Opponent decision | the model gives `p(a \| o)` for every legal action (section 2); `r_{N.a}(o) = r_N(o) * p(a \| o)`; `cfv_N(h) = sum over a of cfv_{N.a}(h)`. |
| Fold leaf | hero folded: `-invested_hero * live(h)`; opponent folded: `+invested_opponent * live(h)`, where `invested` is each player's total contribution so far including the blinds and `live(h)` is the compatible opponent weight at the leaf. |
| Showdown leaf (river) | `Sweeper::river(board, hero_weights, opp_reach)` returns for every hero hand the opponent weight `below`, `tied` and `total`: `cfv(h) = pot * (below + 0.5 * tied) - invested_hero * total`. |
| Chance (next card) | for each dealt card `c`: opponent reach `r(o) * [c not in o]`, hero hands holding `c` get nothing; `cfv_N(h) = (1/m) * sum over c of cfv_{N.c}(h)` with `m = 52 - |B| - 8`, the number of cards unseen by a compatible pair `(h, o)`. This is exact: for a fixed `(h, o)` every compatible card has probability `1/m`. |
| All-in run-out | street closed with a player all-in and cards to come: no betting; `cfv(h)` is the showdown value averaged over the remaining cards, computed with `sweep::sweep_runouts` (`won` and `W` per hero hand): `cfv(h) = (pot * won - invested_hero * W) / m2`, `m2` = number of compatible card sets. |
| Depth-limited leaf (section 4 and 3.6) | `cfv(h) = live(h) * (pot * R * eq(h) - invested_hero)`, `eq` the hero equity against `r` over the remaining cards, `R` the realisation factor of `engine/data/realization.json`. Used only where section 3.6 says so. |

**Fold-leaf live weight.** `live(h)` for all hands at once by inclusion-exclusion, the same identity as the sweep: with per-card, per-pair, per-triple and total accumulators of the opponent reach, `live(h) = total - sum cards + sum pairs - sum triples + r(h)`, zero for hero hands that touch the board. One pass over the live opponent hands, then one over the hero hands.

**Hero reach** (for outputs): `rho_N(h)` is the product of hero's own (pure, 0 or 1) action choices on the path from the root, computed top-down once the choices are known. It does not enter `cfv`.

### 3.3 Cost model (measured, `pilot_br`, single thread)

| Operation | Time |
|---|---|
| `Sweeper::river`, all 270,725 hero hands, uniform opponent | 13.5 ms |
| same, opponent with 20% of the hands | 10.7 ms |
| same, empty opponent (the fixed part: pair table, strengths, sort, hero queries) | 9.3 ms |
| fold leaf (`live_weights`), uniform / 20% dense | 3.5 / 2.8 ms |

So about 70% of a showdown leaf is per-board and per-hero-hand work that no opponent vector can share (the hero queries read the accumulators); a multi-vector sweep would save only the strength/sort part (about 2-3 ms of 13.5). It is not worth building first. Thread scaling is poor: the river tree below is 0.43 s on 1 thread, 0.19 s on 4, 0.15 s on 8 (2.8x at 8 threads; the existing `bench_sweep` shows 2-3.8x). Work was spread over 8 threads in tasks of one dealt card or 12 run-outs each; timings on this machine vary by up to a factor of 2 between runs of the same job (laptop, other processes), so every timing in 3.5 is "typical, repeat runs 0.6x to 1.6x".

### 3.4 Output of one pass and the "street pass"

A pass started at a street's entry node (first decision of the street, or the preflop root) computes `cfv`, the hero choice and the reach vectors for **every betting node of that street at once**, because they all sit in the same subtree. The engine therefore caches per node (section 5) and fills the cache for the whole street from one pass; clicking through the other nodes of the same street costs nothing. A node of a later street starts its own pass, using the parent street's cached hero choices and opponent reach (so the hero reach and opponent reach at its entry are known). If the parent is not cached (a path pasted from outside, e.g. Practice) the engine runs the ancestor passes in order, earliest first.

### 3.5 Opponent-node EVs (pass 2)

`HandStrategy.evs` at an *opponent* node needs the opponent's EV per hand per action against hero's best response, which hero's pass does not give. Pass 2 is the mirror: the opponent's hands are the queried side, hero's pure choices (stored as one byte per hand per hero node of the street, about 3 MB per street) define hero's reach, and the sweep is called with the roles swapped (hero reach as the "opponent weights"). Where the lookahead goes beyond the street, the stored choices of later streets do not exist (they depend on the dealt cards), so pass 2 re-solves each sampled later board with a joint pass (hero BR bottom-up for that board, then the opponent's values top-down); cost about 2-3 times pass 1. Pass 2 runs only when the queried node is an opponent node; hero nodes (the only ones Practice grades) never pay for it. Decided: pass 2 runs lazily after the frequencies are returned (section 0); at a turn opponent node it takes about 2-3 minutes.

### 3.6 Chance sampling and the depth plan

The cost is dominated by the number of showdown and run-out leaves times the number of boards. `pilot_br` is a throwaway best response built on the existing sweep: hero (SB, in position) plays a pure BR against a fixed opponent (BB) whose policy is a threshold on a hash-based surrogate of strength (bets the top 25%, folds the bottom 40% to a bet, raises the top 7%). The surrogate is *not* correlated with real strength, so the pilot measures cost, sampling noise and the effect of tree and depth choices, not exploits: hero wins a lot because the opponent folds 40% to any bet. The tree is the app's postflop tree (1.1) in a single-raised pot (pot 6, 97 bb behind; also a 3-bet pot, pot 20, 90 behind), board Jh7h4d / As / 2c. Two sanity checks pass: a check-down at the river and at the turn is worth exactly 0 against a uniform opponent (`-0.000000` bb), and the river BR EV is stable across thread counts.

**Timing conditions.** The machine is a laptop (Core Ultra 7 355, 8 cores, Windows, balanced plan, **on battery at 18% charge** during the later runs). Timings drift by up to 2.7x between a cold start ("burst") and a long run ("sustained"): the same turn job took 2.6-2.9 s early and 7.5-7.8 s late. Both are given where measured; only compare numbers from one block. Errors do not depend on the machine.

**River (exact, the whole app tree, 8 threads).** Single-raised pot: 0.15-0.23 s (24 fold leaves, 25 showdown leaves); 3-bet pot: 0.10-0.12 s (18 and 19 leaves). One thread: 0.43 s. Target 0.3 s: **met**.

**Turn root, SRP, river tree = the app tree, 8 threads, rivers sampled (K of 48)** (error against the exact all-48 reference, 4 seeds per row, reference EV 7.747 bb):

| K rivers | Time, burst (K=4 only) / sustained | Root EV bias | Root EV sd over seeds | Per-hand EV RMS error |
|---|---|---|---|---|
| 2 | - / 3.9 s | +0.78 bb | 0.20 bb | 6.8 bb |
| 3 | - / 5.9 s | +0.42 bb | 0.13 bb | 5.3 bb |
| 4 | 2.6-2.9 s / 7.8 s | +0.27 bb | 0.079 bb | 4.1 bb |
| 8 | - / 15.1 s | +0.15 bb | 0.018 bb | 2.6 bb |
| 16 | - / 29.6 s | +0.05 bb | 0.015 bb | 1.7 bb |
| 48 (exact) | about 31 s est. / 79-225 s | 0 | 0 | 0 |

Findings: (1) the root EV of a sampled pass is biased upward (hero picks the best action per hand on the same sampled rivers that value it), and the bias falls like 1/K; (2) per-hand EVs are noisy at every K that fits a few seconds (4 bb at K=4 on a 12-20 bb pot), so sampled turn numbers are reliable only as group averages; (3) time is linear in K. Target 2 s: **not met** by the full tree at any usable K.

**Turn root, what the river lookahead may drop** (exact, all 48 rivers, error against the full-tree reference above):

| River tree used in the lookahead | Showdown + fold leaves (K=4 run) | Time, all rivers (sustained) | Root EV | Per-hand RMS error |
|---|---|---|---|---|
| app tree (bets 33/66/pot, raises to 3) | 1004 + 952 | 79-225 s | 7.747 | 0 |
| bets 66% and pot, at most one pot raise | 540 + 488 | 49.6 s | 7.698 | **0.22 bb** |
| bet 66% only, no raise | 228 + 176 | 20.5 s | 4.726 | 3.6 bb |
| no river betting (equity of the run-out) | 76 + 24 | 5.8 s | 2.891 | 6.1 bb |

So the lookahead tree can be cut to "bet 66% or pot, one pot raise" for about half the leaves and a 0.22 bb per-hand error, but not further against an opponent that folds to any bet; dropping river betting altogether loses most of the value (the equity-leaf value is 2.9 bb against 7.7 bb) because this opponent is very exploitable. Against a less exploitable preset the gap would be smaller (not measured).

**Flop root, SRP, flop betting expanded, leaves = equity over all 49 turns x K rivers (ordered pairs), 8 threads** (reference K=47: 1,122 s sustained, EV 2.461 bb; 4 seeds per row):

| K per turn | Runouts per leaf | Time, burst / sustained | Root EV (reference 2.461) | Root EV sd | Per-hand RMS error |
|---|---|---|---|---|---|
| 1 | 49 | - / 6.5 s | 2.532 | 0.025 bb | 0.74 bb |
| 2 | 98 | 4.9 s / 12.4 s | 2.495 | 0.017 bb | 0.42 bb |
| 4 | 196 | 15.9-24.6 s / (259 s, throttled) | 2.450 | 0.010 bb | 0.19 bb |
| 8 | 392 | 49-50 s / - | 2.467 | - | - |
| 16 | 784 | 95-97 s / - | 2.459 | - | - |

The flop tree has 24 fold and 25 equity leaves in this spot (the 3-bet pot has 18 and 19: K=4 took 18.5 s, 25% less). Dropping subtrees whose opponent reach mass is below 0.5% of the root mass removes 9 of the 25 leaves for K=4: 24.6 s became 15.7 s with the root EV unchanged to four digits (2.5023). Flop with the turn betting expanded (the next step down) was not run: from the turn numbers, 25 leaves x 49 turns x one turn pass of 3-4 s (burst) is over an hour, which is why the flop is cut at the flop. Equity leaves are smooth, so their noise is small (unlike the turn's max-over-actions on sampled outcomes), which is why K=2 gives 0.42 bb.

**Other measurements.** Memory: the turn pass peaked at about 1.1 GB resident (this pilot keeps every leaf's reach vector of a street at once; 3.7 gives the target). Preflop was not piloted; it has about 15 leaves valued from the layer A table (section 4), so it is estimated under 0.3 s. Not included in any time: the real opponent policy and bucketing (about 1-3 ms per opponent node and 10-15 ms per board, estimate), pass 2, and the equity output.

**Chosen plan (spec).** Hero BR is exact on the river and approximate above it; every approximation is marked in the result by `quality` and `se_root`.

| Queried street | Betting expanded | Cards | Leaf | Tree below the queried street | Target | Expected (burst / sustained) |
|---|---|---|---|---|---|---|
| River | river, app tree | none to deal | showdown | none | 0.3 s | 0.15-0.23 s: met |
| Turn | turn, app tree | all 48 rivers (exact, no sampling) | showdown | river: bets 66% and pot, at most one pot raise (0.22 bb per-hand error) | 2 s (waived by the user) | about 50 s sustained (measured 49.6 s), less in burst: **not met, accepted** |
| Flop | flop, app tree | 49 turns x 2 sampled rivers, 0.5% mass pruning | equity x `R_flop` over the runout | none (flop is depth-limited) | 10 s | about 3-5 s / 8-12 s: met in burst |
| Preflop | preflop tree | none | layer A equity x `R_pre` | none | none set | under 0.3 s (estimate) |

Where the turn target fails and why: each of 4 rivers is a full river street (about 25 showdown and 25 fold leaves per turn leaf), 19 turn leaves, and 13.5 ms per showdown leaf at 2.8x parallel scaling. The cheapest fixes with numbers: K=2 halves the time (about 2 s burst) but raises the per-hand error from 4.1 to 6.8 bb; the tree "bet 66% only" at K=4 takes 1.8 s but has a 3.6 bb tree error on top; equity leaves at the turn take 0.7 s (K=4) or 5.8 s (exact) but lose most of the exploitation value (6.1 bb per-hand error). **None reaches 2 s with per-hand errors below 3 bb on this machine.** The user chose an exact turn (section 0): all 48 rivers with the reduced river tree, about 50 s per turn node sustained. Split-sample selection (below) is then unused at the turn; it stays specified for any later sampled pass. Because a turn node takes about a minute, the app starts solving a hero turn node as soon as it can be reached (Practice: when the turn card is dealt; Study: when the user navigates to it), shows progress, and cancels the job (`engine_decide_cancel`) when the user leaves the node.

**Split-sample selection (design, to remove the upward bias).** Partition the sampled rivers into two halves A and B (alternate indices). Hero's action per hand is chosen as the argmax of the half-A values; the reported EV of the chosen action comes from half B; then the roles swap and the two results are averaged. Cost equals one pass over all K samples (each half is evaluated once per role, but both halves exist anyway), noise per choice rises (K/2 samples decide), and the bias goes to 0 by construction. The best-response tests check the mean root EV over 8 seeds against the exact reference within 2 standard errors.


### 3.7 Determinism and parallelism

- Sampling is systematic: `n` of `N` cards at evenly spaced indices from a seeded offset (`offset = seed mod (N / n)`, per turn card on the flop: `offset + turn index`); the seed is part of the request config (default 1). The estimator scales the sum by `(N / n) / m`, which is unbiased for every hand.
- Standard error is reported: `se_root` is the standard error of the root EV estimated from the run-to-run spread of the sampling (two half-samples of the sampled cards: even-indexed and odd-indexed picks give two independent estimates; `se_root = |a - b| / 2`), in bb. It is 0 for exact passes.
- **Thread-count independence**: each task (one dealt card, or a chunk of run-outs) returns a vector; results are added to the parent in task order (a worker may add task `t` only after `t - 1`; finished results wait in a buffer bounded by the number of workers). Each worker owns a `Sweeper` (megabytes of scratch: allocate once). With that, the result is bit-identical for any thread count, as in M4. The pilot did not do this (it summed in completion order); the ordered reduction costs a little buffer memory and no measurable time.
- Memory (measured): the flop pass peaked at about 250 MB resident and the turn pass at about 1.1 GB, because the pilot keeps the reach vector of every leaf of a street tree at once. The implementation evaluates leaves depth-first and frees reach vectors early; target under 600 MB at the turn including the opponent-EV pass (estimate).
- Cancellation: workers check an atomic flag between tasks (a superseded Practice or Study request stops within one task, tens of ms).

### 3.8 Equity output

`HandStrategy.equity` is hero's equity against the opponent's reach at the node, all-in over the unseen cards, computed once per output node: river exact (one sweep), turn exact (48 sweeps, about 0.2-0.5 s), flop 256 systematic run-outs (about 1.3 s on 8 threads, RMS error about 0.6 pp per hand per README layer C), preflop from the layer A table (section 4). It is computed after the BR pass and is optional in the contract; if it is not requested (`want_equity = false`) the output carries NaN.

## 4. Preflop: depth-limited to the flop

A full walk from preflop to the river is not feasible live (3.6). The preflop pass expands the preflop betting tree only (SB: fold, limp, raise; the raise cap of 4; all-in at the cap) and values the leaves where the hand reaches the flop or ends.

- **Fold leaves**: exact, as in 3.2.
- **All-in leaves** (a 5-bet called): hero equity against the opponent's reach times the pot, `R = 1` (nothing to realise).
- **Reaches-the-flop leaves** (limp and check; any call that does not put a player all-in): `cfv(h) = live(h) * (pot * R * eq(h) - invested_hero)`. `eq(h)` is hero's all-in equity against the opponent's leaf range over a random flop, turn and river. `R = R(leaf street = flop, hand class, seat, SPR, archetype)` is read from `engine/data/realization.json` (4.2). The flop-end leaves of the flop pass (3.6) use the same function with `leaf street = turn`.

### 4.1 Equity from the layer A table, not from sampling

Per-hand equity from sampled boards is too noisy for preflop decisions (a 2,000-board sample gives about 1 pp per hand, which is about 0.4 bb of EV on a 40 bb pot, larger than many preflop EV gaps). The layer A table already holds exact, pooled equities against nested top-share ranges: `eq_random_hu` (100%) and `eq_vs_T05, T10, T20, T35, T50, T75`, per suit-isomorphism class, built with exact card removal. Preflop opponent leaf ranges are intervals of the same ranking (2.2.1), so:

- For a hero class `i`, `F_i(x) = x * eq_i(x)` is the equity mass against the top share `x` of the ranking. Knots: `F_i(0) = 0` and the seven tabled shares. Interpolate with a monotone cubic (PCHIP; derivative `f_i(x) = F_i'(x)` is the equity against hands at ranking position `x`).
- The opponent's leaf reach is binned by ranking position into 1,000 cells of equal range share (cell weight `w_c` = average reach of the hands in the cell); `eq_i = sum_c w_c * f_i(x_c) / sum_c w_c`, one multiply-add per cell per class: 16,432 classes x 1,000 cells, about 16 M operations per leaf (estimate: 10-20 ms).
- Error: PCHIP on seven knots against the true `F_i`. **Unvalidated.** The calibration run measures it on held-out shares (equity against `top_range(0.15)` and `top_range(0.28)` by sampled boards) and reports it; if it exceeds 1 pp the spec adds knots to layer A (a table rebuild, M4).
- Cost of the whole preflop root pass: the preflop tree has about 15 leaves; with the equity step above the estimate is under 0.3 s on 8 threads. Pass 2 (opponent EVs) is the same cost again.

### 4.2 Realisation factors R

`R` turns equity into realised equity. It is the only place layer D needs data about how hands play after the flop, and it is calibrated by simulation (SPEC 8), not assumed:

- Key: leaf street (2: leaf into the flop, leaf into the turn), hand class (25: suit pattern, 5 values - rainbow, single-suited, double-suited, three-suited, monotone - times the quintile of `eq_random_hu` among all hands), seat of the hand's owner (2), SPR at the leaf, `stack behind / pot`, in 4 buckets with edges `[3, 6, 12]` (so under 3, 3-6, 6-12, 12+), archetype (5). 2,000 numbers.
- Application: `realised share = R * eq`, not capped at 1 (decided with the user 2026-12-10: against an exploitable opponent a hand's realised share can exceed the pot). `R = 1` is the identity.
- File `engine/data/realization.json`: `{ "version": 1, "provenance": { "seed", "samples", "fit_error", "git_commit", "date" }, "spr_edges": [3, 6, 12], "classes": { "suit_patterns": [...], "eq_quintile_edges": [...] }, "r": [leaf][archetype][seat][spr][class] }` with arrays nested in that order, archetype order nit, tag, lag, station, maniac and seat order SB, BB. A placeholder with every entry 1 is committed first; the calibration run overwrites it.
- Until it is calibrated, `R = 1` everywhere, marked in code with `// shortcut: R = 1 until the calibration run replaces realization.json`.
- **Known risk.** With `R = 1` the preflop pass values a hand as if it checked down to showdown. Hands that realise more equity than they have (suited nut-flush hands, hands that play well in position) are undervalued, hands that realise less (offsuit rags, out of position) are overvalued, so preflop BR ranges are too wide for the latter and too tight for the former. The size of the error is unknown until the calibration run; a second effect that `R` cannot capture at all is the value of exploiting the opponent after the flop (3.6 shows how large that is against a very exploitable opponent: leaf equity value 2.7 bb vs 7.2 bb for the full lookahead on the pilot turn spot). Section 9 lists both as risks the user should weigh.

## 5. Outputs, units, cache key

### 5.1 One node

For a node `N` the engine returns, for the acting seat's hands with `reach > 0` (the hands array of `NodeStrategy`), in hand-index order:

- `reach` (f32): the acting seat's reach (`HandStrategy.weight`). For hero, 0 or 1, or `1/k` on exact ties.
- `freqs` (f32 x A): hero nodes: the pure BR (0/1, ties split); opponent nodes: the model's `p(a | h)`. `A` actions in the order of the node's `actions` list of the TS tree (ids `f, c, x, b33, b66, b100, r100, allin`; the Rust tree reproduces that order, 1.1). Sum to 1 per hand.
- `evs` (f32 x A): bb, same units as section 0. Hero nodes: `cfv_{N.a}(h) / live_N(h)` per action. Opponent nodes: pass 2 (3.5): the opponent hand's EV of taking action `a` and then facing hero's BR. A hand with no live opponent (impossible) is dropped.
- `equity` (f32): 3.8, NaN if not requested.
- plus, for the other seat, the hands with `reach > 0` and their `reach` (for `getRange`).
- Summary: `freqs` weighted by reach, `totalCombos = sum reach`, `ev = sum(reach * sum_a freq_a * ev_a) / sum(reach)`, `se_root`, and a `quality` code: 0 exact, 1 sampled lookahead, 2 depth-limited (equity leaves with `R`).

The TS side builds `NodeState` itself (`tree.ts`) and aligns arrays by the node's action order; Rust returns no node.

### 5.2 Cache and request config

- **Cache key**: `(profile hash, exploiting seat, spot id, path)`, path joined with `.`. Rust keeps an LRU by bytes (default 768 MB: a solved street holds 150-250 MB, and a line needs its earlier streets cached); one street pass inserts every node of the street (3.4). TS keeps its own LRU of decoded results and drops it whenever the profile or the seat changes.
- A node's entry stores only the live hands; typical size 2-8 MB.
- Request config (fixed by the engine, not exposed): sampling per street (3.6), seed 1, threads = all but one.

### 5.3 Wire format

Little-endian binary, returned as a raw response (the pattern of `engine_top_range`). All arrays start at 4-byte aligned offsets.

| Offset | Type | Content |
|---|---|---|
| 0 | u32 | magic `0x44435048` |
| 4 | u32 | version 1 |
| 8 | u32 | `A` actions |
| 12 | u32 | `N` acting hands |
| 16 | u32 | `M` other-seat hands |
| 20 | u32 | quality (0, 1 or 2) |
| 24 | f64 | summary EV |
| 32 | f64 | total combos |
| 40 | f64 | `se_root` |
| 48 | u32[N] | acting hand index |
| | f32[N] | reach |
| | f32[N*A] | freqs, hand-major |
| | f32[N*A] | evs, hand-major |
| | f32[N] | equity |
| | u32[M] | other-seat hand index |
| | f32[M] | other-seat reach |
| | u32[M] | other-seat hand index |
| | f32[M] | other-seat reach |

## 6. Acceptance tests for M7

All run by the harness work (`engine/tests/layer_d.rs`, fast versions; `harness` and `calibrate_r` for the long ones). The archetype harness plays `N` hands of hero BR against each preset: deal a hero hand and an opponent hand uniformly from the compatible combos weighted by reach at the start node, hero takes the BR action, the opponent samples its policy, boards are dealt at random, hands play to the end; report profit in bb/100 with its standard error.

1. **Known leaks are found.** On a fixed set of 8 seeded river spots (a pot-size check to hero in position): *Fewer bluffs against the calling station than against the nit*: the share of hero's betting weight held by hands in the bottom half of its range by strength is at least 2x higher against the nit than against the station. *Thinner value against the station*: the bet frequency of hero's hands between the 50th and 75th strength percentile is higher against the station than against the nit in every spot. *More bluffs against the nit than against the TAG*: same measure, nit above TAG. Thresholds come from the defaults of 2.2; they are tests of direction and size on the defaults, and a changed default can fail them, which is the point.
2. **BR is at least as good as any fixed alternative.** For each preset and the 8 spots, hero EV at the root under BR is at least the EV of: (a) always check/call; (b) the archetype's own policy used as hero's strategy (the mirror); (c) the mock heuristic strategy, dumped once per spot into `engine/data/mock_river_spots.json` by a TS script (per-hand frequencies at hero's node). The evaluation of a fixed strategy runs the same recursion with a `HeroPolicy` in place of the argmax (section 7.1). Pure tolerance `1e-6` bb.
3. **Simulation agrees with computation.** The mean profit of `N` simulated hands, started at a river and a turn node, differs from the computed root EV by at most `3 * sqrt(SE_sim^2 + se_root^2)`. `N` is chosen so `SE_sim <= 0.05` bb (about 100,000 hands for a 10 bb pot).
4. **Zero-sum bookkeeping.** In an exact or sampled-lookahead pass (not with depth-limited leaves, where `R` breaks zero-sum on purpose), at the root, `sum over h of rho(h) * cfv_hero(h) + sum over o of r(o) * cfv_opp(o)` is 0 within `1e-6` of the pot, where `cfv_opp` is the pass-2 value computed with hero's reach `rho` as the weights. Both sums are the same double sum over compatible pairs of the two players' profits, which cancel.
5. **Determinism**: a fixed seed gives bit-identical results with 1 thread and with 8; the tree fixture (1.3) passes; `Profile::hash` has a fixed test vector.
6. **Harness result**: hero BR has a positive win rate against every preset with its SE reported (no minimum size is claimed: against the calling station and TAG it may be small).

## 7. Interfaces (frozen before the build starts)

The blocks below are normative and are copied verbatim into `engine/src/decide/mod.rs`, `engine/src/api.rs` (signatures), `src-tauri/src/engine_bridge.rs` (signatures), `src/engine/types.ts` and `src/engine/profileStore.ts`. Names marked `// stub` get `todo!()` bodies in the freeze commit; the implementation fills them.

### 7.1 Rust: `engine/src/decide/mod.rs`

```rust
//! Layer D: opponent model, game tree, best response. See SPEC_D.md.

pub mod bucket;
pub mod br;
pub mod opponent;
pub mod realization;
pub mod tree;

use crate::canon::HANDS;

pub const NUM_PARAMS: usize = 32;
pub const PARAM_NAMES: [&str; NUM_PARAMS] = [
    "pre_open",
    "pre_limp",
    "pre_vs_limp_raise",
    "pre_defend",
    "pre_3bet",
    "pre_cont_3bet",
    "pre_4bet",
    "pre_cont_4bet",
    "pre_5bet",
    "pre_cont_5bet",
    "flop_value_bet",
    "flop_bluff_bet",
    "flop_check_raise",
    "flop_raise_vs_bet",
    "flop_fold_to_bet",
    "flop_fold_to_raise",
    "turn_value_bet",
    "turn_bluff_bet",
    "turn_check_raise",
    "turn_raise_vs_bet",
    "turn_fold_to_bet",
    "turn_fold_to_raise",
    "river_value_bet",
    "river_bluff_bet",
    "river_check_raise",
    "river_raise_vs_bet",
    "river_fold_to_bet",
    "river_fold_to_raise",
    "size_sens",
    "size_bias",
    "reraise",
    "commit_spr",
];
/// Index of each parameter in `Profile::params` (same order as `PARAM_NAMES`).
pub mod param {
    pub const PRE_OPEN: usize = 0;
    pub const PRE_LIMP: usize = 1;
    pub const PRE_VS_LIMP_RAISE: usize = 2;
    pub const PRE_DEFEND: usize = 3;
    pub const PRE_3BET: usize = 4;
    pub const PRE_CONT_3BET: usize = 5;
    pub const PRE_4BET: usize = 6;
    pub const PRE_CONT_4BET: usize = 7;
    pub const PRE_5BET: usize = 8;
    pub const PRE_CONT_5BET: usize = 9;
    pub const FLOP_VALUE_BET: usize = 10;
    pub const FLOP_BLUFF_BET: usize = 11;
    pub const FLOP_CHECK_RAISE: usize = 12;
    pub const FLOP_RAISE_VS_BET: usize = 13;
    pub const FLOP_FOLD_TO_BET: usize = 14;
    pub const FLOP_FOLD_TO_RAISE: usize = 15;
    pub const TURN_VALUE_BET: usize = 16;
    pub const TURN_BLUFF_BET: usize = 17;
    pub const TURN_CHECK_RAISE: usize = 18;
    pub const TURN_RAISE_VS_BET: usize = 19;
    pub const TURN_FOLD_TO_BET: usize = 20;
    pub const TURN_FOLD_TO_RAISE: usize = 21;
    pub const RIVER_VALUE_BET: usize = 22;
    pub const RIVER_BLUFF_BET: usize = 23;
    pub const RIVER_CHECK_RAISE: usize = 24;
    pub const RIVER_RAISE_VS_BET: usize = 25;
    pub const RIVER_FOLD_TO_BET: usize = 26;
    pub const RIVER_FOLD_TO_RAISE: usize = 27;
    pub const SIZE_SENS: usize = 28;
    pub const SIZE_BIAS: usize = 29;
    pub const RERAISE: usize = 30;
    pub const COMMIT_SPR: usize = 31;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Seat { Sb, Bb }
impl Seat {
    pub fn other(self) -> Seat { match self { Seat::Sb => Seat::Bb, Seat::Bb => Seat::Sb } }
    pub fn index(self) -> usize { match self { Seat::Sb => 0, Seat::Bb => 1 } }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Street { Preflop, Flop, Turn, River }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Archetype { Nit, Tag, Lag, Station, Maniac }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActionKind { Fold, Check, Call, Bet, Raise, Allin }

/// Mirrors `Action` in src/solutions/types.ts (no label).
#[derive(Clone, Debug, PartialEq)]
pub struct Action {
    pub id: String,
    pub kind: ActionKind,
    /// Total chips the actor has committed on this street after the action, bb.
    pub amount: f64,
    pub size_frac: Option<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Terminal { Fold { winner: Seat }, Showdown }

/// Mirrors `NodeState` in src/solutions/types.ts. Arrays are indexed by `Seat::index()`.
#[derive(Clone, Debug, PartialEq)]
pub struct NodeState {
    pub spot_id: String,
    pub path: Vec<String>,
    pub street: Street,
    pub board: Vec<u8>,
    pub pot: f64,
    pub stacks: [f64; 2],
    pub committed: [f64; 2],
    pub to_act: Option<Seat>,
    pub awaiting_board: bool,
    pub terminal: Option<Terminal>,
    pub actions: Vec<Action>,
}

/// Mirrors `SizingConfig` and `SpotConfig`.
#[derive(Clone, Debug, PartialEq)]
pub struct Sizing {
    pub preflop_raise_fracs: Vec<f64>,
    pub max_preflop_raises: u32,
    pub postflop_bet_fracs: Vec<f64>,
    pub postflop_raise_fracs: Vec<f64>,
    pub max_postflop_raises: u32,
}
#[derive(Clone, Debug, PartialEq)]
pub struct SpotConfig { pub id: String, pub stack_bb: f64, pub sb: f64, pub bb: f64, pub sizing: Sizing }

/// Opponent parameters, order of `PARAM_NAMES`. Plain data.
#[derive(Clone, Debug, PartialEq)]
pub struct Profile { pub params: [f32; NUM_PARAMS] }
impl Profile {
    /// Exactly `NUM_PARAMS` finite values inside the ranges of SPEC_D 2.2.
    pub fn from_slice(values: &[f32]) -> Result<Profile, String> { todo!() }   // stub
    /// The five presets of engine/data/profiles.json.
    pub fn preset(a: Archetype) -> Profile { todo!() }                          // stub
    /// FNV-1a 64 of b"hupl-profile-v1" then each param's f32 bits, little-endian, -0.0 as 0.0.
    pub fn hash(&self) -> u64 { todo!() }                                       // stub
}

/// What the policy may read about a node.
pub struct NodeView<'a> {
    pub street: Street,
    pub board: &'a [u8],
    pub actor: Seat,
    pub pot: f64,
    pub to_call: f64,
    pub stack_behind: f64,
    pub opp_stack_behind: f64,
    /// Aggressive actions so far on this street; a postflop opening bet counts 1.
    pub raises_this_street: u32,
    /// Preflop: the SB limped (called the big blind).
    pub limped: bool,
    pub actor_checked_this_street: bool,
    /// Legal actions of the actor, in tree order.
    pub actions: &'a [Action],
}

/// Preflop ranking of every hand: cumulative share interval of its class in the eq_random order.
/// `top(f)(h) = clamp((f - lo[h]) / (hi[h] - lo[h]), 0, 1)`.
pub struct PreflopRanking { pub lo: Vec<f32>, pub hi: Vec<f32> }

pub struct PolicyCtx<'a> {
    pub view: NodeView<'a>,
    /// The acting seat's reach at this node, `HANDS` entries.
    pub reach: &'a [f32],
    /// Postflop only.
    pub buckets: Option<&'a bucket::NodeBuckets>,
    pub ranking: &'a PreflopRanking,
}

pub trait OpponentModel: Send + Sync {
    /// For every action index `a` of `ctx.view.actions` and every hand `h` with `reach[h] > 0`, writes
    /// `p(a | h)` to `out[a * HANDS + h]`; entries of hands with no reach may be left unspecified.
    /// For each live hand the probabilities over the actions sum to 1.
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]);
    fn profile_hash(&self) -> u64;
}

/// A fixed hero strategy, for evaluating alternatives to the best response (SPEC_D 6).
pub trait HeroPolicy: Send + Sync {
    /// Same layout as `OpponentModel::policy`, for hero's hands.
    fn policy(&self, ctx: &PolicyCtx, out: &mut [f32]);
}
```

`engine/src/decide/bucket.rs` (opponent model):

```rust
/// Per-node bucket values for every hand (SPEC_D 2.3).
pub struct NodeBuckets { pub strength_pct: Vec<f32>, pub draw: Vec<f32> }   // HANDS entries each

/// Per-board structures; build once per board, reuse across nodes.
pub struct BoardBuckets { /* strengths, sorted order, draw masks */ }
impl BoardBuckets {
    pub fn new(eval: &crate::eval::Evaluator, board: &[u8]) -> BoardBuckets;      // stub
    /// Weighted percentile of each hand inside `reach`; draw values copied through.
    pub fn percentiles(&self, reach: &[f32], out: &mut NodeBuckets);                // stub
}
```

`engine/src/decide/opponent.rs` (opponent model): `pub struct ProfileModel { profile: Profile }` implementing `OpponentModel`; `pub fn load_presets(json: &str) -> Result<[(Archetype, Profile); 5], String>`; `pub fn preflop_ranking(eq_random_by_class: &[f64], classes: &crate::canon::Classes) -> PreflopRanking`.

`engine/src/decide/realization.rs` (tree and best response; the file `engine/data/realization.json` is a placeholder of 1s until the calibration run):

```rust
pub struct Realization { /* tables of SPEC_D 4.2 */ }
impl Realization {
    pub fn identity() -> Realization;                                    // stub: R = 1 everywhere
    pub fn load(json: &str) -> Result<Realization, String>;              // stub
    /// leaf_street: Flop or Turn (the street the hand is about to see).
    pub fn factor(&self, leaf_street: Street, hand: usize, seat: Seat, spr: f64, a: Archetype) -> f32;  // stub
}
```

`engine/src/decide/tree.rs` (tree and best response): the five functions of 1.2.

`engine/src/decide/br.rs` (tree and best response):

```rust
use super::{realization::Realization, *};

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
    pub fn plan(street: Street, seed: u64) -> Sampling { todo!() }   // stub
}

#[derive(Clone, Debug)]
pub struct BrConfig {
    pub exploiting: Seat,
    pub threads: usize,
    pub sampling: Sampling,
    pub want_equity: bool,
    pub want_opponent_evs: bool,
    pub archetype: Archetype,          // for the realization factors (4.2)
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
    pub evs: Vec<f32>,                 // same layout, bb
    pub equity: Vec<f32>,              // NaN when not requested
    pub other_hands: Vec<u32>,
    pub other_reach: Vec<f32>,
    pub summary_ev: f64,
    pub total_combos: f64,
    pub se_root: f64,
    pub quality: u8,                   // 0 exact, 1 sampled lookahead, 2 depth-limited
}

/// One pass from the entry node of `path`'s street (or the preflop root); returns every betting
/// node of that street, the queried node included. Ancestor passes run first when `parents` does
/// not hold them. `cancel` is checked between tasks.
pub fn solve_street(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    realization: &Realization,
    config: &BrConfig,
    parents: &dyn Fn(&[String]) -> Option<std::sync::Arc<NodeResult>>,
    cancel: &std::sync::atomic::AtomicBool,
) -> Result<Vec<NodeResult>, String>;                                  // stub

/// Value of a fixed hero strategy at a node, same output shape (SPEC_D 6, test 2).
pub fn evaluate_fixed(
    spot: &SpotConfig,
    path: &[String],
    model: &dyn OpponentModel,
    hero: &dyn HeroPolicy,
    config: &BrConfig,
) -> Result<NodeResult, String>;                                       // stub
```

### 7.2 Rust: `engine/src/api.rs` (layer D part, app wiring) and Tauri

```rust
/// Request validated at the boundary; errors, never panics.
pub struct DecideRequest {
    pub spot_id: String,
    pub path: Vec<String>,
    pub exploiting: crate::decide::Seat,
    pub params: Vec<f32>,          // NUM_PARAMS values
    pub want_equity: bool,
}

impl Engine {
    /// Cached; one pass fills the cache for the whole street. Returns the wire format of SPEC_D 5.3.
    pub fn decide(&self, request: &DecideRequest, cancel: &std::sync::atomic::AtomicBool) -> Result<Vec<u8>, String>;  // stub
}
```

Tauri commands (`src-tauri/src/engine_bridge.rs`; registered next to the four existing ones):

```rust
/// Raw response: the bytes of SPEC_D 5.3. `exploiting_seat` is "SB" or "BB"; `params` has 32 values.
/// Heavy work runs on a blocking thread; `request_id` lets the client cancel.
#[tauri::command]
pub async fn engine_decide(
    state: State<'_, EngineState>,
    spot_id: String,
    path: Vec<String>,
    exploiting_seat: String,
    params: Vec<f32>,
    want_equity: bool,
    request_id: u64,
) -> Result<Response, String>;

/// Sets the cancel flag of a running `engine_decide`; unknown ids are ignored.
#[tauri::command]
pub fn engine_decide_cancel(state: State<'_, EngineState>, request_id: u64);
```

Request arguments are small (JSON); the large vectors only travel in the response, as raw bytes.

### 7.3 TypeScript: `src/engine/types.ts` (additions) and `src/engine/profileStore.ts`

```ts
// ---- Opponent profile (SPEC_D 2) ----
export type Archetype = 'nit' | 'tag' | 'lag' | 'station' | 'maniac';
export const ARCHETYPES: readonly Archetype[] = ['nit', 'tag', 'lag', 'station', 'maniac'];
export const ARCHETYPE_LABELS: Readonly<Record<Archetype, string>> = {
  nit: 'Nit',
  tag: 'TAG',
  lag: 'LAG',
  station: 'Calling station',
  maniac: 'Maniac',
};

export const PARAM_IDS = [
  'preOpen',
  'preLimp',
  'preVsLimpRaise',
  'preDefend',
  'pre3bet',
  'preCont3bet',
  'pre4bet',
  'preCont4bet',
  'pre5bet',
  'preCont5bet',
  'flopValueBet',
  'flopBluffBet',
  'flopCheckRaise',
  'flopRaiseVsBet',
  'flopFoldToBet',
  'flopFoldToRaise',
  'turnValueBet',
  'turnBluffBet',
  'turnCheckRaise',
  'turnRaiseVsBet',
  'turnFoldToBet',
  'turnFoldToRaise',
  'riverValueBet',
  'riverBluffBet',
  'riverCheckRaise',
  'riverRaiseVsBet',
  'riverFoldToBet',
  'riverFoldToRaise',
  'sizeSens',
  'sizeBias',
  'reraise',
  'commitSpr'
] as const;
export type ParamId = (typeof PARAM_IDS)[number];

export type ParamGroup = 'preflop' | 'flop' | 'turn' | 'river' | 'general';
export interface ProfileParamDef {
  id: ParamId;
  group: ParamGroup;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: 'share' | 'ratio' | 'pots';
  help: string;
}

export const PROFILE_PARAMS: readonly ProfileParamDef[] = [
  { id: 'preOpen', group: 'preflop', label: 'SB raises first in', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of all hands the small blind raises with when first to act.' },
  { id: 'preLimp', group: 'preflop', label: 'SB limps', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Next share of hands, below the raising range, that the small blind limps.' },
  { id: 'preVsLimpRaise', group: 'preflop', label: 'BB raises vs limp', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the big blind raises when the small blind limps.' },
  { id: 'preDefend', group: 'preflop', label: 'BB defends vs open', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the big blind continues with (call or 3-bet) against an open.' },
  { id: 'pre3bet', group: 'preflop', label: 'BB 3-bets', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the big blind 3-bets (inside its defending range).' },
  { id: 'preCont3bet', group: 'preflop', label: 'SB continues vs 3-bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the small blind continues with against a 3-bet.' },
  { id: 'pre4bet', group: 'preflop', label: 'SB 4-bets', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the small blind 4-bets (inside its continuing range).' },
  { id: 'preCont4bet', group: 'preflop', label: 'BB continues vs 4-bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the big blind continues with against a 4-bet.' },
  { id: 'pre5bet', group: 'preflop', label: 'BB 5-bets', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the big blind 5-bets all-in (inside its continuing range).' },
  { id: 'preCont5bet', group: 'preflop', label: 'SB calls a 5-bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of hands the small blind calls an all-in 5-bet with.' },
  { id: 'flopValueBet', group: 'flop', label: 'Bets for value', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range, by made-hand strength, that bets when checked to.' },
  { id: 'flopBluffBet', group: 'flop', label: 'Bluffs', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range that bets as a bluff, taken from the weakest hands and the best draws.' },
  { id: 'flopCheckRaise', group: 'flop', label: 'Check-raises', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range (strong hands and draws) that raises after checking and facing a bet.' },
  { id: 'flopRaiseVsBet', group: 'flop', label: 'Raises a bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range that raises a bet when it was not the one to check first.' },
  { id: 'flopFoldToBet', group: 'flop', label: 'Folds to a pot-size bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range, weakest first, that folds to a pot-size bet; smaller bets fold less (see Size sensitivity).' },
  { id: 'flopFoldToRaise', group: 'flop', label: 'Folds to a raise', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range, weakest first, that folds when its bet or raise is raised.' },
  { id: 'turnValueBet', group: 'turn', label: 'Bets for value', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range, by made-hand strength, that bets when checked to.' },
  { id: 'turnBluffBet', group: 'turn', label: 'Bluffs', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range that bets as a bluff, taken from the weakest hands and the best draws.' },
  { id: 'turnCheckRaise', group: 'turn', label: 'Check-raises', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range (strong hands and draws) that raises after checking and facing a bet.' },
  { id: 'turnRaiseVsBet', group: 'turn', label: 'Raises a bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range that raises a bet when it was not the one to check first.' },
  { id: 'turnFoldToBet', group: 'turn', label: 'Folds to a pot-size bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range, weakest first, that folds to a pot-size bet; smaller bets fold less (see Size sensitivity).' },
  { id: 'turnFoldToRaise', group: 'turn', label: 'Folds to a raise', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range, weakest first, that folds when its bet or raise is raised.' },
  { id: 'riverValueBet', group: 'river', label: 'Bets for value', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range, by made-hand strength, that bets when checked to.' },
  { id: 'riverBluffBet', group: 'river', label: 'Bluffs', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range that bets as a bluff, taken from the weakest hands and the best draws.' },
  { id: 'riverCheckRaise', group: 'river', label: 'Check-raises', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range (strong hands and draws) that raises after checking and facing a bet.' },
  { id: 'riverRaiseVsBet', group: 'river', label: 'Raises a bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range that raises a bet when it was not the one to check first.' },
  { id: 'riverFoldToBet', group: 'river', label: 'Folds to a pot-size bet', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range, weakest first, that folds to a pot-size bet; smaller bets fold less (see Size sensitivity).' },
  { id: 'riverFoldToRaise', group: 'river', label: 'Folds to a raise', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Share of the range, weakest first, that folds when its bet or raise is raised.' },
  { id: 'sizeSens', group: 'general', label: 'Size sensitivity', min: 0, max: 2, step: 0.05, unit: 'ratio', help: 'How strongly fold frequency follows the pot odds of the bet: 0 ignores size, 1 is proportional.' },
  { id: 'sizeBias', group: 'general', label: 'Bet size bias', min: -1, max: 1, step: 0.05, unit: 'ratio', help: 'Negative favours the smallest bet sizes, positive the largest (all-in counts as the largest).' },
  { id: 'reraise', group: 'general', label: 'Re-raise share', min: 0, max: 1, step: 0.01, unit: 'share', help: 'Top share of the range that re-raises when its bet is raised, if a re-raise is legal.' },
  { id: 'commitSpr', group: 'general', label: 'Commit threshold (SPR)', min: 0, max: 3, step: 0.05, unit: 'pots', help: 'When a call leaves at most this many pots behind, fold frequencies are halved (pot committed).' },
];

const preset = (archetype: Archetype, values: readonly number[]): OpponentProfile => ({
  archetype,
  params: Object.fromEntries(PARAM_IDS.map((id, i) => [id, values[i] as number])) as Record<ParamId, number>,
});

/** Every value is an assumption (SPEC_D section 2.5), not data. Order of values = PARAM_IDS. */
export const PRESET_PROFILES: Readonly<Record<Archetype, OpponentProfile>> = {
  nit: preset('nit', [0.55, 0, 0.2, 0.45, 0.08, 0.12, 0.04, 0.06, 0.02, 0.03, 0.25, 0.04, 0.04, 0.04, 0.55, 0.7, 0.22, 0.03, 0.05, 0.04, 0.6, 0.75, 0.18, 0.02, 0.05, 0.04, 0.65, 0.8, 1, -0.5, 0.03, 1]),
  tag: preset('tag', [0.8, 0, 0.45, 0.65, 0.14, 0.3, 0.07, 0.14, 0.035, 0.07, 0.4, 0.15, 0.08, 0.08, 0.4, 0.55, 0.35, 0.12, 0.08, 0.08, 0.45, 0.6, 0.3, 0.1, 0.07, 0.07, 0.5, 0.65, 0.8, 0, 0.05, 1]),
  lag: preset('lag', [1, 0, 0.6, 0.8, 0.25, 0.45, 0.12, 0.22, 0.06, 0.12, 0.45, 0.28, 0.15, 0.14, 0.3, 0.4, 0.4, 0.25, 0.14, 0.13, 0.35, 0.45, 0.35, 0.2, 0.12, 0.12, 0.4, 0.5, 0.6, 0.3, 0.1, 1]),
  station: preset('station', [0.6, 0.4, 0.1, 0.85, 0.05, 0.5, 0.03, 0.3, 0.02, 0.2, 0.12, 0.02, 0.02, 0.02, 0.12, 0.25, 0.1, 0.02, 0.02, 0.02, 0.15, 0.3, 0.08, 0.01, 0.02, 0.02, 0.18, 0.35, 0.3, 0, 0.01, 1.5]),
  maniac: preset('maniac', [1, 0, 0.75, 0.9, 0.4, 0.6, 0.25, 0.4, 0.15, 0.3, 0.55, 0.45, 0.25, 0.28, 0.2, 0.3, 0.5, 0.4, 0.22, 0.25, 0.22, 0.3, 0.45, 0.35, 0.2, 0.22, 0.25, 0.3, 0.4, 0.7, 0.2, 0.5]),
};

export interface OpponentProfile {
  archetype: Archetype;
  /** Every value in the range of its `PROFILE_PARAMS` entry; order of `PARAM_IDS` is the wire order. */
  params: Readonly<Record<ParamId, number>>;
}

// ---- Decide (SPEC_D 5) ----
export type Seat = 'SB' | 'BB';

export interface DecideRequest {
  spotId: string;
  path: readonly string[];
  exploitingSeat: Seat;
  profile: OpponentProfile;
  wantEquity?: boolean;
}

/** 0 exact, 1 sampled lookahead, 2 depth-limited (equity leaves scaled by realisation factors). */
export type DecideQuality = 0 | 1 | 2;

export interface DecideResult {
  quality: DecideQuality;
  summaryEv: number; // bb
  totalCombos: number;
  seRoot: number; // bb, 0 when exact
  actions: number; // A, the length of the node's action list
  acting: {
    index: Uint32Array; // combo ids (src/solutions/combos.ts)
    reach: Float32Array;
    freqs: Float32Array; // hand-major, index * actions + a
    evs: Float32Array; // bb, same layout
    equity: Float32Array; // NaN when not requested
  };
  other: { index: Uint32Array; reach: Float32Array };
}

// In EngineClient (existing interface), add:
//   decide(request: DecideRequest, signal?: AbortSignal): Promise<DecideResult>;
// The browser stub rejects with the existing "available in the desktop app" error; the Tauri client
// calls `engine_decide` with params = PARAM_IDS.map((id) => profile.params[id]) and a fresh request
// id, and calls `engine_decide_cancel` when `signal` aborts.
```

`src/engine/profileStore.ts`:

```ts
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PARAM_IDS, PRESET_PROFILES, PROFILE_PARAMS } from './types';
import type { Archetype, OpponentProfile, ParamId, Seat } from './types';

export interface OpponentState {
  profile: OpponentProfile;
  /** The exploiting seat: hero's seat. The opponent plays the other one. */
  heroSeat: Seat;
  setProfile: (profile: OpponentProfile) => void;
  /** Values are clamped to the parameter's range. */
  setParam: (id: ParamId, value: number) => void;
  /** Restores the preset of `archetype` (default: the current archetype). */
  resetToPreset: (archetype?: Archetype) => void;
  setHeroSeat: (seat: Seat) => void;
}

/** True when any parameter differs from the preset of the profile's archetype. */
export const isCustomised = (p: OpponentProfile): boolean =>
  PARAM_IDS.some((id) => p.params[id] !== PRESET_PROFILES[p.archetype].params[id]);

const clamp = (id: ParamId, v: number): number => {
  const def = PROFILE_PARAMS.find((d) => d.id === id);
  return def ? Math.min(def.max, Math.max(def.min, v)) : v;
};

export const useOpponentStore = create<OpponentState>()(
  persist(
    (set, get) => ({
      profile: PRESET_PROFILES.tag,
      heroSeat: 'BB',
      setProfile: (profile) => set({ profile }),
      setParam: (id, value) =>
        set({ profile: { ...get().profile, params: { ...get().profile.params, [id]: clamp(id, value) } } }),
      resetToPreset: (archetype) => set({ profile: PRESET_PROFILES[archetype ?? get().profile.archetype] }),
      setHeroSeat: (heroSeat) => set({ heroSeat }),
    }),
    { name: 'hupl:opponent:v1' },
  ),
);
```

Presets in TS are a copy of `engine/data/profiles.json`; a Vitest test reads that file and compares every value (and the Rust side loads the same file), so the two cannot drift.

### 7.4 Spec numbers the code must not change without a spec change

`NUM_PARAMS = 32` and the parameter order; the wire format of 5.3; the hash seed string; the realisation key and edges (4.2); `ALLIN_THRESHOLD = 0.9` and every tree rule of 1.1.

## 8. Known risks and what is an assumption

Assumptions (labeled again so none hides): every opponent parameter default (2.2); the bucket definitions and the `0.6 d + 0.4 (1 - s)`, `s + 0.5 d` scores (2.3, 2.4); the size-choice rule (2.2.2); the commitment halving (2.4); the draw-out count ignoring nut-ness; the hand-class key and SPR edges of `R` (4.2); the leaf function `R * eq` (uncapped); the lookahead and sampling plan (3.6); the PCHIP interpolation of the layer A tiers (4.1); the acceptance thresholds of section 6.

Risks:

1. **Depth limits undervalue exploitation after the flop.** Flop and preflop nodes value the future by equity times `R`. `R` can correct how much equity a class realises, but it cannot represent that hero's later betting wins extra against an exploitable opponent. On the pilot turn spot the leaf-equity value was far below the full-lookahead value against the exploitable pilot opponent (3.6 table). The effect shrinks as the opponent gets less exploitable, and the calibration run reports it per archetype, but the preflop and flop recommendations will lean toward realising equity and away from bluffing lines that only pay off later.
2. **Chance sampling is biased upward at hero decisions, and per-hand noise is large.** Choosing the best action per hand on the same samples that value it overestimates the best action (measured, 3.6). Per-hand EV errors of several bb at the sample sizes that fit the time targets make single-hand EV readings unreliable, though aggregates (matrix cells, categories) are far better. Split-sample selection (3.6) removes the bias, not the noise.
3. **`R = 1` until the calibration run.** Preflop and flop leaf values are then plain equity (4.2).
4. **The best response is only as good as the model.** Against an unbalanced model BR is extreme: it bluffs or folds whole classes of hands (a pure strategy), and it will exploit artifacts of the model's rules (for instance the surrogate "bluffs from the weakest hands", 2.4) that no real player has. Read results as "what beats this model", not as advice.
5. **Opponent-node EVs cost 2-3x** (3.5) and carry the same sampling noise.
6. **Timing is noisy on the development laptop** (up to 2-3x between runs of the same job), and every pilot number excludes the real opponent policy and bucketing (about 1-3 ms per node and 10-15 ms per board, 2.3, estimates): treat the measured times as a lower bound of 20-40%.
7. **Memory.** The pilot holds every leaf's reach vector of a street tree at once (1 MB each); its peak was about 1.1 GB on the turn node. The implementation must evaluate leaves depth-first and drop reach vectors early (target under 600 MB).
8. **PCHIP on seven layer A knots** may be too coarse for narrow opponent intervals (4.1); validated by the calibration run.
9. **The TS and Rust trees can drift**; the committed fixture (1.3) is the only guard.
10. **Hero is pure.** Exact ties split; a hand that is within noise of indifference flips between actions as sampling changes. The UI should not read meaning into small frequency differences at sampled nodes.

## 9. Decisions for the user

Resolved with the user on 2026-12-09 (recorded in section 0): exact turn (all 48 rivers, reduced river tree); lazy opponent-node EVs; approximate nodes marked, with group EVs instead of single-hand EVs at sampled or depth-limited nodes; preset defaults frozen and `R` calibrated once. Still open: none.
