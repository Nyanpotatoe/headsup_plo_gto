# HU PLO Lab

A web app for studying heads-up Pot-Limit Omaha (cash, 100bb, SB on the button), modeled on how
GTO Wizard works.

- **Study**: walk the action tree, deal boards, and read the strategy as a 13x13 matrix of the two
  highest cards, narrowed by the 3rd/4th cards and suits, with a hand table and category breakdown.
  Every spot has its own link.
- **Practice**: get dealt hands in a drill, act, and get graded by EV loss against the strategy, with
  session stats. "Open in Study" shows the same decision in Study.

**The strategies are not solver output.** They come from a deterministic heuristic model that is
internally consistent but not GTO. Real solutions can be plugged in (see below).

## Running it

Node 22.22+, 24.15+ or 26+.

```
npm install
npm run dev        # development server
npm run build      # type check and production build into dist/
npm run preview    # serve the production build
```

The development build of React is noticeably slower when large ranges change (up to about a second
per navigation in Study). Use `build` and `preview` to judge speed.

| Command | What it does |
|---|---|
| `npm test` | Vitest, once |
| `npm run test:watch` | Vitest, watching |
| `npm run coverage` | Tests with coverage (target: 90% or more of `core` and `solutions`) |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |

In development, `/__ui` shows a gallery of the shared components.

### Practice keys

`1`-`9` actions left to right, `F` fold, `C` check or call, `R` largest bet or raise, `Space` or
`Enter` continue and next hand.

## Architecture

```
        main thread                                        web worker
  +---------------------------+
  |  app    router, shell     |
  +-------------+-------------+
                |
  +-------------v-------------+      +----------------+
  | features/study            |----->|  ui            |
  | features/practice         |      |  components    |
  +-------------+-------------+      +----------------+
                | SolutionProvider + React hooks
  +-------------v-------------+      messages      +---------------------------+
  | solutions                 |<------------------>| solutions/worker          |
  | provider, tree, hooks     |  packed ranges     | range engine, matrix,     |
  +-------------+-------------+                    | strategy models           |
                |                                  +-------------+-------------+
  +-------------v------------------------------------------------v-------------+
  | core    cards, hand evaluator, canonicalization, categories, equity       |
  +---------------------------------------------------------------------------+
  | lib     formatting, seeded RNG, assert                                    |
  +---------------------------------------------------------------------------+
```

`core` is pure poker logic with no React or DOM. Features never import each other: Practice links to
Study through its URL. The full import rules are in [DESIGN_RULES.md](DESIGN_RULES.md) §2.

A range is 270,725 combos preflop, so strategy work runs in the worker and results cross over as
typed arrays. Work that stays on the main thread (grouping table rows, categorizing) runs in slices.
If the worker crashes, the request is retried once on a new one; a second crash is shown on screen.

### URLs

Study keeps its state in the query:
`/study?spot=hu-100&path=r100.c.board:Ks7d2c.x&cell=AKs&low=QJ&suits=s,h,,&pattern=double-suited&merged=1`.
`path` is the action ids and dealt cards joined by `.`; `hand=AsKhQdJc` preselects a hand.

## Plugging in a real solver

Everything above `solutions` talks to one interface, `SolutionProvider` in
[src/solutions/types.ts](src/solutions/types.ts):

| Method | Returns |
|---|---|
| `listSpots()` | The spots on offer: stacks, blinds, bet sizing |
| `getNode(spotId, path)` | Street, board, pot, stacks, who acts, legal actions, or how the hand ended |
| `getStrategy(spotId, path, query?)` | Every in-range combo with weight, frequencies and EVs, plus a summary of the full range |
| `getHandStrategy(spotId, path, hand)` | One combo, even one that never gets there (`weight` 0) |
| `getMatrix(spotId, path, selection)` | Aggregates for the 169 matrix cells and the 3rd/4th card options |
| `getRange(spotId, path, player)` | A player's reach-weighted range |

Then:

1. Implement the interface, for example in `src/solutions/solverProvider.ts`.
2. Return it from `createDefaultProvider()` in `src/solutions/index.ts`.

The rules an implementation has to keep:

- Amounts are in big blinds. `freqs[i]` and `evs[i]` line up with `node.actions[i]`; frequencies sum
  to 1.
- `NodeStrategy.hands` holds only combos with weight above 0, ordered as the app should list them.
  Cards within a hand are sorted by rank descending, equal ranks as spades, hearts, diamonds, clubs.
- `HandStrategy.key` names a suit-equivalence class: combos sharing a key share a strategy.
- Reject illegal paths with an error; the screens show it and offer a way back.
- Paths use the app's action ids (`f`, `x`, `c`, `b33`, `r100`, `allin`, `board:Ks7d2c`). A solver
  with a different tree must describe it through `getNode`; `nodeAt` in `src/solutions/tree.ts` can
  be reused if the sizing fits `SpotConfig`.
- Practice deals random boards, so a provider that only solved some boards needs Practice to be
  restricted to them first.
- Keep heavy work off the main thread.

Optional extensions (`RequestAwareProvider` in `src/solutions/requests.ts`): superseding requests by
`channel`, and filtering where the hands are computed (`supportsFilterSpec`).

To replace only the strategy numbers while keeping the tree, ranges and worker, implement a
`StrategyModel` (`src/solutions/models/types.ts`) and register it in `models/registry.ts`.

## Desktop app

The web app is packaged with Tauri 2 (`src-tauri/`) for Windows (NSIS installer) and Linux (AppImage). The builds are **unsigned**.

Run and build locally (needs Rust, plus Visual Studio Build Tools on Windows or the webkit2gtk 4.1 packages on Linux):

- `npm run desktop:dev` opens the app against the Vite dev server.
- `npm run desktop:build` writes the installer to `src-tauri/target/release/bundle/`.

### Cutting a release

1. Bump `version` in `package.json` and commit.
2. `git tag v0.1.0 && git push origin v0.1.0`. GitHub Actions (`.github/workflows/release.yml`) builds both files and attaches them, with `How to install.txt`, to a **draft** release. (The workflow can also be started by hand with a tag name.)
3. Open the draft on GitHub and **publish** it. The links below only work for published releases.

Permanent download links (the file names never include a version):

- `https://github.com/<owner>/headsup_plo_gto/releases/latest/download/HU-PLO-Lab-Setup.exe`
- `https://github.com/<owner>/headsup_plo_gto/releases/latest/download/HU-PLO-Lab.AppImage`

This works without any setup when the repo is public. Alternatively, send the same two files plus `How to install.txt` through any file-sharing service; nothing else is needed.

Optional: publish to a separate public repo instead (for example if the source repo is private). Create a repo that holds only releases, create a fine-grained token with Contents read/write on it, then add the repository variable `RELEASE_REPO` (`owner/name`) and the secret `RELEASE_TOKEN`. The links above then use that repo.

### What recipients see

- Windows: SmartScreen warns about an unsigned app. Click "More info", then "Run anyway". The installer is per-user (no admin rights).
- Linux: `chmod +x HU-PLO-Lab.AppImage` (or "Allow executing file as program"), then run it. Newer distributions may need `libfuse2` (`libfuse2t64` on Ubuntu 24.04).

## Project documents

- [engine/README.md](engine/README.md) and [engine/SPEC.md](engine/SPEC.md): the PLO4 engine
