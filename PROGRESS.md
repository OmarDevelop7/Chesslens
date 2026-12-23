# ChessLens 4.3.0 — progress

Working file for the 4.3.0 pass described in the owner's spec. A fresh session should be able to
resume from this file plus the spec.

- Branch: `4.3.0` (off `main` at `6c2bf9e`; base for the spec is `f0dc0f4` + two CI fixes). `main`
  is not touched, nothing is tagged, nothing is released without the owner's word.
- Environment used: Linux, Node 22, `npm ci` from the lockfile, `xvfb-run` for the app.
- No new runtime dependencies. Nothing in `engine/` (the Stockfish binary is fetched by
  `scripts/check-engine.js`), so the desktop engine is absent in this environment and the app runs
  on the in-page engine — every engine claim below is marked accordingly.

## How to reproduce the checks here

    npm ci
    npm test                       # 216 pass / 0 fail / 13 skipped on the baseline
    npm run lint:gate              # 308 warnings, baseline 309
    npm run typecheck:gate         # 435 diagnostics, baseline 435
    npm run css:gate               # not worse than baseline
    npx electron-builder --linux dir --publish never
    node scripts/screenshot-sweep.js --out /tmp/sweep-base     # 9 screens x 4 sizes x 2 languages
    python3 scripts/screenshot-diff.py /tmp/sweep-before /tmp/sweep-after

`scripts/screenshot-sweep.js` seeds its own library and reloads the page; a capture without that
reload photographs the empty states.

## Phase 0 — baseline (done)

- `npm test`: 216 pass, 0 fail, 13 skipped (the skips are the engine/display tests that need the
  Stockfish binary or a display; see `test/README.md`).
- `npm run lint:gate`: 308 warnings against a baseline of 309 (one fewer than the baseline).
- `npm run typecheck:gate`: 435 diagnostics, exactly the baseline.
- `npm run css:gate`: duplicateSelectors3plus 162 (baseline 162), important 306 (baseline 317),
  rules 2055 (baseline 2058) — not worse.
- `npx electron-builder --linux dir` builds; the packaged app boots under `xvfb-run`.
- Baseline screenshots: 72 files, every screen (`home lib stats set board game game-mv game-mis
  anl`) at 420x560, 860x800, 1180x800, 1920x1080, Arabic and English, in `/tmp/sweep-base`.
- No pre-existing failures to record: the baseline is green.

## Phase 1 — broken behaviour (in progress)

- **1.1 Lichess toggle** — confirmed by reading and by clicking in the running app: the two items in
  `#isite` are `<b role="tab">` (`app/index.html`), and the delegated click handler in
  `app/app.js` only accepts `button, a[data-nav], [data-set], [role="button"], [data-i],
  [data-act]`, so the click returns before the `#isite` branch. Every other clickable element in the
  page was checked against that selector (list below); this is the only one that falls through.
- **1.2 Depth dialog Cancel** — confirmed: `dlgDepth()` writes `s.selectedIndex` on the real
  `#dp` select and dispatches `change`, whose handler stores `SET.di` and calls `store.set()`, so
  Cancel/Escape/backdrop keep the change.
- **1.3 Library grid box** — confirmed by computed style: `#lib .gr` undoes the background and the
  box, but `cards.css` still paints `.gr::before` (the masked hairline ring) over the whole grid, so
  the grid is outlined as if it were one card.
- **1.4 White pawn outside its square** — reproduced by measuring the animated piece: during
  `animMove` the piece is scaled to 1.06 of its square (73.1px piece in a 69px square) and blurred
  up to 1.7px, so it paints past its square on every side and past the board edge on edge squares.
  A captured mid-slide frame also shows the moving white pawn drawn dark, because the animated
  `filter: blur()` replaces the piece's own drop shadow. Not yet fixed.

## Owner must verify

- Anything Windows: the installer, the NSIS flow, and the flag rendering in 5.1 (Windows does not
  draw flag emoji).
- Anything that needs the owner's synced accounts (Chess.com / Lichess import).
- Anything that needs the real Stockfish binary (the native engine pool, Phase 2.1's retry path).
