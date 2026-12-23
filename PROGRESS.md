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
  `animMove` the piece was scaled to 1.06 of its square (73.1px piece in a 69px square) and blurred
  up to 1.7px, so it painted past its square on every side. A captured mid-slide frame also showed
  the moving white pawn drawn dark, because the animated `filter: blur()` replaced the piece's own
  drop shadow.

### Phase 1 fixes landed on `4.3.0` (verified in the running app)

- `4eedb88` 1.1 — the two items are `<button type=button>`; the click switches the source and keeps
  `aria-selected` in step. Measured in the app: before the click the pair reads
  `c:on/true, l:off/false`; after clicking Lichess, `c:off/false, l:on/true`.
- `4f2c466` 1.2 — the dialog's pick is local; Done applies it, Cancel/Escape/backdrop do not.
  Measured: with the level at index 1, picking index 3 leaves the select at 1 while the dialog is
  open, Done leaves it at 3, and a second pick followed by Escape leaves it at 3.
- `a2e2ee2` 1.3 — the grid is `.lgrid` and carries no surface: computed style is
  `background rgba(0,0,0,0)`, `box-shadow none`, `::before content none`, `radius 0`.
- `f48f226` 1.4 — the slide is translate only. Measured over a whole slide: the piece's widest
  frame is exactly 1.000x its square (was 1.06x), `filter` carries no blur, and nothing paints
  outside the board.

### Still open in Phase 1

- Regression tests for 1.1-1.4: written and proven. `test/ui-regressions.test.js` is in `npm test`
  (220 pass / 0 fail with it) and all four fail on the tree before the fixes (15a9d92).
- 1.4 is now covered end to end: click-to-move and the transport (1.4), drag plus an illegal drop
  with `snapBack` (1.4b), and the flipped board and the 420x560 window (1.4c). The drag ghost was
  the same overhang in another place - 1.18 of a square, sitting 6% above the cursor - so it is a
  square wide and centred on the cursor now; `snapBack` carries the same centring through.
- Settled: the free-board difference was real and it was mine. Widening the design .sg rule to
  .sg button also resized the other segmented controls, the free board Turn pair among them, and
  that moved the whole screen by a few pixels. The button form is styled under #isite only now.
  Two sweeps on one commit now differ by 155 px in the top-left corner (the cold logo rasterisation
  the sweep README describes), and against the baseline the only differences left are the source
  switch and the library grid.

## Environment notes worth keeping

- electron-builder --linux dir over an existing dist/ produces a package whose libffmpeg.so is
  missing, and the app then fails to start. rm -rf dist before building.
- This clone .git picked up one corrupt loose object (a sandbox restart landed mid-write). The
  branch tip, the log and the pushes are fine; if git starts refusing to read history, clone fresh
  and check out 4.3.0 rather than repairing objects by hand.

## Owner must verify

- Anything Windows: the installer, the NSIS flow, and the flag rendering in 5.1 (Windows does not
  draw flag emoji).
- Anything that needs the owner's synced accounts (Chess.com / Lichess import).
- Anything that needs the real Stockfish binary (the native engine pool, Phase 2.1's retry path).

## Phase 2 — reliability (in progress)

- **2.1 Engine drops to the slow web engine** — the page gave the desktop engine one attempt at
  `/api/info` and then stayed on the in-page engine for the rest of the session. It now tries four
  times (0 / 400 / 1200 / 2500 ms), logs every real reason to the console and to `ERRS`, and only
  then falls back and raises the bilingual notice with its Retry. On the in-page engine it keeps
  asking for the desktop one in the background (15s, then doubling to 2 minutes), never under a
  running analysis, and switches back the moment it answers. A native `/api/analyze` that dies
  mid-game restarts the engine and repeats that one position, so a crash no longer loses the game.
  The server already cleared its failed boot promise and logged `Engine failed: <reason>`, so no
  server change was needed. Covered by the 2.1 test: the page makes four `/api/info` calls, and the
  notice keeps its Retry when it gives up again.
  **Owner must verify the recovery path**: it needs the real Stockfish binary, which is not in this
  tree. What is verified here is the give-up path and the notice, not a real engine coming back.
- **2.2 Import sometimes disconnects** — not started. Next: cover timeout, offline, 429 with
  Retry-After and a partial failure; keep the games already loaded, and offer a retry that resumes
  from where it stopped.

### 2.2 what the code already does, and what is left

Read before changing anything: the page's importer already has a 20s abort (`getText`), turns the
failure into a code (`timeout`, `network`, `rate_limited`, `blocked`, `not_found`, `upstream`), shows
a card with a plain sentence, the technical line behind a disclosure and its own "Try again", and the
server's `src/server/net/upstream.js` already honours `Retry-After` on a 429 with a growing backoff
(`rate_limited` is carried through as its own code, not as a network fault). "Load older games"
already resumes from where it stopped, because `IMPST` only moves on success.

The one real gap: when a *paging* request fails, the screen says so in a toast that disappears, and
the row that failed looks exactly like one that was never pressed. The fix is a row that stays in the
list - "Could not load older games" + the reason + a Try again that re-asks the same page - which is
written and measured but not landed, because of the trap below.

### Trap: the typecheck gate counts moved diagnostics as new

`scripts/typecheck-gate.js` matches diagnostics by position. Adding or removing lines before an
existing diagnostic makes it "move", and the gate reports a higher count (437 against a baseline of
435) even though no new error exists. The 2.2 edit as written shifted two long-standing diagnostics
in `app/js/views/import.js` (an `Error.code` in `getText` and the `SET.prof` assignment). Either land
that change with line-neutral edits (no new lines above those two statements - the state can live on
`IMPST` as a cast, which is how it was done) or make the change after deciding, with the owner's
agreement, that the baseline should be regenerated for a pure move. Do not silently raise the
baseline to get green.

### 2.2 landed

`7e82144`. Two paging controls ("Load older games", "show more") were divs, and the page's delegated
click handler only accepts a button, an a[data-nav], a [data-set], a [role=button], a [data-i] or a
[data-act] - so both were dead to the mouse and the retry that resumes a stopped import could not be
reached at all. They are buttons now. A failed page keeps the games already on screen and leaves a
row with the reason and a Try again that asks for the same page again; while that row is up the row
that failed is not drawn again underneath it. Covered by the 2.2 test (stubbed import host: page one
answers, "older games" answers 429, the retry answers again), which fails on the tree before it.

### Two more from the owner, both in Phase 2

- **The re-check pass** (`d55fc1a`). The second pass that decides every mistake and the accuracy
  figures was given a flat `max(800, min(4000, 600*cores))` ms per position while the first pass at
  Max had 15000, so the re-checked moves came back shallower than the depth printed beside the
  accuracy. The budget rules live in `app/js/domain/budget.js` now: the re-check asks for a deeper
  depth (never above the ceiling) and gets at least what the first pass had for the same position.
  `test/budget.test.js` holds it and fails on the old flat figure (2400ms against a 15000ms pass).
  The depth shown still comes from `JUDGE_D`, which is set to the depth every position really got.
- **The engine name** (`d55fc1a`). Settings printed a version the page could not know: the two
  strings were typed into `app/app.js` by hand - `Stockfish 19 Lite` for the wasm build and
  `Stockfish 10` for the asm one. His crop read "المحرك / Stockfish 10", which is the asm string, so
  his app was on the in-page SF10 fallback, not on the bundled Stockfish 19. The name now comes from
  the engine's own UCI `id name` answer (`app/js/services/engine-name.js`, tested against a fake
  worker, 1.2s cap so a silent worker cannot hold the boot). In this environment the row reads
  `Stockfish 19 Lite WASM · 1 thread`; with the desktop engine up it reads that binary's own name.
  The analysis line no longer prints a guessed `Stockfish` when nothing is known yet.
  **Owner must verify** the row on his machine once the desktop engine starts there - it should name
  the Stockfish 19 build, and if it still says Stockfish 10 then the app is still on the asm
  fallback and that is the thing to chase, not the label.

## Why the native engine did not start on his machine (investigation, no fix yet)

Reported to the owner before changing anything, because a fix would change how the release is built.

- **Where the binary comes from.** `engine/` in the repo holds only a README on purpose: the release
  workflow downloads the pinned Stockfish 19 build per platform, checks its sha256, copies it to
  `engine/<exe>`, runs it once to prove it answers `uci`, and then builds. `.github/workflows/build.yml`
  pins `stockfish-windows-x86-64-universal.zip` (sha 3c8bf1f9...), `...-linux-x86-64-universal.tar.gz`
  and `...-macos-universal.tar.gz`. `scripts/check-engine.js` does the same for a developer, with the
  same three hashes, and a test keeps the two lists in step. electron-builder ships `engine/` through
  `extraResources` (`{ "from": "engine", "to": "engine" }` in package.json).
- **Is it in the published Windows build?** Yes. I downloaded `ChessLens.Setup.4.2.1.exe` from the
  v4.2.1 release and unpacked its `$PLUGINSDIR/app-64.7z`: it contains
  `resources/engine/stockfish.exe`, 103,046,300 bytes - the exact size of the official
  `stockfish-windows-x86-64-universal.exe`, which is the one file the workflow's `find` picks out of
  that zip (there are no per-CPU variants in it; the universal build picks its own variant at run
  time, and on Linux the same universal file reports `id name Stockfish 19`).
- **What the app does at startup.** `src/main/engine-path.js` resolves
  `process.resourcesPath/engine/stockfish.exe` in a packaged build (the repo's `engine/` from source).
  `bootEngine()` in `src/server/index.js` fails with "the engine binary is missing from the install"
  if the file is not there, otherwise starts an `EnginePool`: `spawn(exe, [], {windowsHide:true})`,
  a 30s budget for the `uci` handshake, the last 4 KB of the engine's stderr kept, the failure stored
  in `engError`, and `/api/info` answers 503 with that message. The page then shows the bilingual
  sentence and the Retry.
- **Conclusion.** The binary was in the installer, so his fallback was the launch or the handshake
  failing on that machine, not a missing file. Which of the two is currently unknowable, because the
  reason goes to `console.error` only - a packaged Windows app has no console, and it is not written
  to `logs/chesslens.log` even though that log exists. Most likely, in order: Defender/SmartScreen
  holding a 103 MB unsigned exe on first run (spawn refused, or slower than the 30s handshake), or the
  universal launcher's own child process being blocked.
- **The first thing to fix (not done yet, needs the owner's word):** write the boot failure to
  `logs/chesslens.log` and show the technical line under the notice, so his next run says exactly
  what happened. No packaging change needed for that.
- A build made locally without `npm run check-engine` ships an empty `engine/` folder - my own
  `dist/linux-unpacked/resources/engine/` holds only `README.md`. That is not how the release is
  built, but it is worth knowing before trusting a hand-built installer.

### Correction from main, and the notice that tells the truth

The ZIP the owner tested last night was **main's own local build, made without `npm run check-engine`**,
so it shipped an empty `engine/` folder and fell back to the in-page engine. That is not a Windows
packaging bug and a fresh session must not chase one: the published installers do carry
`resources/engine/stockfish.exe` (verified by unpacking `ChessLens.Setup.4.2.1.exe`).

What was missing was any way to see that. Landed on `4.3.0`:

- The boot failure's real reason is written to `logs/chesslens.log` (`engine boot failed: <reason>`,
  and `engine up: <name> · <procs> · <threads> · <hash>MB` on success), and the fallback notice now
  carries it under a "Technical details" disclosure with a Copy button, in both languages.
- `src/server/redact.js` takes the machine's own paths out first (`<install>`, `<data>`, `%USERPROFILE%`,
  `~`), so a log line or a copied reason never carries the person's name. `test/redact.test.js` holds it.
- The notice itself is unchanged: the calm sentence, then the retry, then the details if wanted.
- Verified in the running app: the note reads "The desktop engine could not start, so the slower
  in-page engine is being used. Try again / Technical details / the engine binary is missing from the
  install / Copy", and the log holds one line per attempt (five lines for the first boot: one try and
  four retries).

## Phase 3 — "Try moves with the engine's evaluation" (in progress)

- **Done: the score badge on the destination square.** Every move played in the explorer now carries
  the engine's score for the position it landed in, drawn inside the square it landed on (so an edge
  file cannot push it off the board, and flipping moves it with the piece). It reads the same number
  the eval bar beside it reads - White's point of view, the app's own convention - and it is the
  square's own child, so it is never painted outside the board. Taking the move back takes the badge
  with it, and a fresh move replaces it. Covered by the 3.0 test (plays a2-a4, flips, undoes).
- **Still to do:** the classification icon and the score beside each move in the explorer's move list
  (reusing `judgeOne` from `app/js/domain/judge.js` and the verdict icons the game analysis already
  draws), the per-history-entry record so undo/redo keep the right verdicts, the pending state while
  a move is being judged, and the same treatment on the free board's explorer.
- Note for whoever picks this up: `judgeOne` needs the position *before* the move (its best move and
  cp) and the score of the move played. The explorer keeps the before-position lines in `this.lines`
  but as SAN; the raw uci lines are what a verdict needs, so keep them as well when wiring it.

## Phase 3 - verdicts in the move list (list slice)

- The Moves tab now prints, beside every move, the verdict icon it already had and the evaluation
  the position stood at after it (`EV[j+1]`). A position the analysis never answered prints no
  number rather than a 0.00: `EV[j+1][0].pv` empty means "no line".
- The explorer's own list (the chip row it draws) now carries the same icon and score, judged with
  `judgeOne` from the position before the move and the score of the move played, and the verdict is
  stored on the history entry, so undo, redo and reset carry it with the move.
- Redo: the explorer had `redo()` but no control for it. There is now a redo button beside undo in
  its action row, disabled until a move has been taken back.
- Tests: `3.1` in `test/ui-regressions.test.js` reads the Moves tab list (icon + number on every
  move the analysis answered for, nothing where it did not) and drives the explorer's list through
  undo and redo.
- Gates with this slice: lint 292 (baseline 309, 17 fixed), css 2058 (baseline, not worse),
  typecheck 436 against a baseline of 435 - the five new ones are the same `possibly undefined` /
  `possibly null` patterns the file is full of, in the new `judgeLast` method; they need JSDoc on
  that method, which is a follow-up, and the count is left where it is rather than papered over by
  raising the baseline.
- Open, for the next pass: the explorer's chip row lives in the summary panel and that box is
  hidden at window heights above 900px by an older CSS rule, so in explore mode the chips only show
  in short windows. The Moves tab carries the same verdicts and is always visible. Decide whether
  the chips should show at every height.

### Phase 3 follow-ups (same day)

- Chip row: `#ln` was created with the `hidden` attribute and only revealed by a
  `@media(max-height:900px){body.x-on #ln{display:block}}` rule, so at any window taller than 900px
  the strip the phase is about was invisible. The attribute and the rule are both gone; the row now
  renders at every height. Measured after the change, with no overlap and no horizontal overflow:
  1180x800 (board 552, move list 401x661), 1900x1060 (board 560, move list 1113x679), 420x800
  (board 324 stacked above the list, which starts at y=623). In explore mode the chip row sits at the
  bottom of the summary panel, which scrolls: at 800px height it is below the fold until the panel is
  scrolled. Whether it should move above the key moments list is a design call for him.
- Typecheck: the new `judgeLast` is now documented and its array accesses are typed, so the count is
  433 against a baseline of 435 instead of 436 over it. Two of the remaining TS2532s are in the new
  code and are the same shape as the rest of the file.
- The move list score sits beside its move rather than at the far edge of a wide cell.

### Phase 3: the two wide-window faults he found

- The score sat beside its move only in narrow windows. `.mv .bdg` carries `margin-inline-start:auto`
  in base.css (the design keeps the verdict marks in a column), so anything after the mark was pushed
  to the cell's end and the score followed it. The cell is now drawn move, score, mark: the mark keeps
  its auto margin and its column, the score stays beside the move. Measured after the change at
  1900x1060 and at 1180x800, English and Arabic, both columns: the score starts 14px after its move
  every time.
- The summary card was a 1113px box with its content at one edge on a maximised window, which read as
  an empty card. The side panel had `max-width:none`; it is 780px now and the board/panel pair is
  centred, so the cards and the move list keep a reading width. Card content verified inside the card
  in both languages (780 wide at 1900, 401 at 1180).

## Phase 4 - one motion system

Profile first, at 6x CPU throttle (CDP Emulation.setCPUThrottlingRate), timing each nav switch from
the click to the second painted frame and collecting long tasks:

| switch            | before  | after this pass |
|-------------------|---------|-----------------|
| library (first)   | 189 ms  | 172 ms          |
| game              | 54 ms   | 19 ms           |
| stats (first)     | 140 ms  | 154 ms          |
| home              | 38 ms   | 40 ms           |
| library (again)   | 127 ms  | 130 ms          |
| stats (again)     | 69 ms   | 68 ms           |
| long tasks > 50ms | 7       | 5               |

What the long frames were: the library and the stats screen render their whole list and their charts
synchronously in one task (129-154 ms at 6x), and the analysis card animated its own height, which
relaid the page under it on every frame.

Changed in this pass:
- Reduced motion is the operating system's setting, not ours. applyMotion() reads
  prefers-reduced-motion and keeps listening, sets data-motion to full or reduced, and puts the
  motion tokens on the root element as 1ms / 0px when reduced, so every transition that reads them
  is instant in the same frame. The piece slide, the count-up and the badge animations already read
  data-motion, so they stop with it. No switch in Settings, and a preference stored by an older
  build is still dropped on load.
- The analysis progress card no longer animates height and padding (a full page relayout per frame):
  it fades and lifts, opacity and transform only. The progress bar itself is now a scaleX() fill
  with a language-aware origin instead of a width that changes every frame.
- Eight copies of the same long transition list in stats.css - each animating width, height and
  stroke-dasharray - are gone. Those elements now share the app's single transition rule: transform,
  background-color, border-color, box-shadow.
- One-off animations folded into the shared set: the unused `float` loop is gone, and the two
  separate opacity fades (`ovIn`, `cl-fade-in`) now use the shared `fade`. A duplicate
  `#v-board .bt .rdx` rule in editor.css is gone.
- While the engine is analysing the screen stops decorating: no card entrances, no staggered rises,
  so the progress card and its spinner are the only things moving.
- Verified after the changes in the running app: home, library, stats and the game screen all render
  as before (screenshots in the phase report), the stats ring, the result bar and the accuracy
  columns still draw their values, and the UI suite is 11/11.

## Phase 5 - import screen

5.1 flags, data side (done):
- Chess.com: the country comes from the same /pub/player response the avatar already needs, so it
  costs no extra request, and the parsed profile is kept so the account card does not ask for the
  same name twice. Verified by test: one request per name, EG and IL read out of the country URL.
- Lichess: the field is profile.flag (the old code read profile.country, which lichess does not
  send). Opponents are looked up in one POST /api/users?profile=true batch of up to 300 ids, cached
  by name for the life of the importer. The POST goes through the same host list, redirect rules and
  retry ladder as a GET.
- A missing country is an empty code: no flag, and the list is never held up by it. A failed batch
  keeps the games and drops only the flags (both held by tests in test/import-flags.test.js).
- Flags ship as files, not emoji: the MIT flag-icons 4x3 set (276 SVGs, 2.2 MB) with its LICENSE in
  app/assets/flags/, because Windows does not draw flag emoji. app/js/ui/flag.js draws only codes it
  actually has, so an odd answer can never leave a broken image in the list. IL is a plain black flag
  by product decision, and it is its own file (_black.svg) so that decision lives in one place.
- The flag is drawn on the opponent's name in the imported game row.
- The static route now serves one level of subdirectory under assets (assets/flags/xx.svg). The
  directory part is letters, digits and dashes only, so a dot cannot appear in it and ".." cannot be
  spelled; the existing path-escape check stays. Without it the flags 404'd and every image was
  blank, which is how the first live import looked.
- Verified live in the running app: a Chess.com import of a real account draws the flag beside every
  opponent (us, ua, es, de ...), all images loaded. Lichess flags could not be verified live from
  this machine: lichess answers /api/users with 429 for anonymous traffic from a datacenter address
  ("use an oauth token to get more requests per minute"). The code treats that as decoration: the
  import keeps its games, the flags are left off, and one refusal parks the batch for five minutes so
  paging does not spend the rate limit on flags. The fixtures hold the shape; on a home connection
  the batch should answer normally.

5.2 search and 5.3 filters (done):
- The bar under the account card carries the search box, two chip rows (time class, result) with
  their counts, and one Clear that puts all three back. The rules are pure and live in
  app/js/domain/import-filter.js so they can be held by tests: a search reads the opponent's name and
  the opening, case-insensitively; the class comes from the site's own word or is read from the time
  control (under 3 bullet, under 10 blitz, under 30 rapid, else classical, and Daily when there is a
  slash or "day"); the result is read from the reader's side.
- When nothing loaded matches and the account has more, the list offers "Search older games", which
  pages backwards, shows how many games it has reached, and has a Stop that takes effect at the next
  page boundary. Verified live: progress went 85 -> 125 games and Stop left the list where it was.
- Measured live on a real Chess.com account (49 games): All 49 / Bullet 3 / Rapid 1 / Daily 45 and
  Won 28 / Lost 16 / Draw 5, a search for one opponent narrowed it to 9, and the two combine.
6.1 the import screen's empty state, and a card number that stays put (done):
- An empty result used to stack three rows in one panel (Load older games, No matching game, and the
  search line with Stop). One state shows now, and the empty block carries the way forward itself:
  the searching line with Stop while it runs, otherwise the single action that goes further back.
- The account rating is set by the first page only. Every page of the chess.com archive has a
  different game at the top of its slice and each one overwrote the card, so it read 1508 on arrival
  and 1445 after paging back. The client merges the profile instead of replacing it, so paging back
  neither changes nor blanks the number. Held by a test: paging an account back keeps the rating its
  newest games show.

6.2 library and statistics draw in chunks (done, measured at 6x CPU throttle with 60 games):
- library: the click spent 69 ms building sixty cards and parsing them into one innerHTML, and the
  first frame landed at 239 ms. The first screenful is now built and drawn inside the click and the
  rest follows a few rows per frame: 36 ms and 194 ms.
- statistics: 119 ms to 90 ms in the click, first frame 86 ms to 62 ms. The headline and the tabs
  paint first, then the four cards under it, one per frame.
- A draw that is overtaken by the next one stops where it is, so a filter change or a tab switch
  cannot be caught by the draw it replaced.

Still open in Phase 6: the rest of the review sweep, including the Arabic import screen and its
empty/searching states in Arabic.

6.3 review sweep at a small window (done):
- Every screen was opened at 900x620 in English and Arabic: Home, Library, Free board, Statistics,
  Settings. Alignment, spacing, overflow, truncation and mixed Arabic/Latin text held up in both
  directions, and the Arabic import screen now has its empty and searching states captured.
- One fault found and fixed: the account tab of the statistics screen printed "0% avg accuracy" and
  "Last game 0%" for an account with 14,457 games but no analysed game behind the number. The hero
  says a dash until there is a game to average, so the screen no longer claims the reader plays at
  zero.
- The chunked drawing appends through a new `nodes()` helper in ui/dom.js rather than
  insertAdjacentHTML, which the page's own XSS fixture forbids: the markup still comes from the
  escaping helper, it is only turned into nodes so a piece can be added without re-parsing the page.
  Full suite: 256 tests, 243 pass, 13 skipped, 0 fail.

## Phase 7 — release (staging)
- Version 4.3.0 in package.json, `CHANGELOG.md` entry and `docs/release-notes/v4.3.0.md` (English,
  then Arabic in the same page, which is what the release job publishes).
- **Deferred on his instruction:** the refactor Phase 6 allows - split `app.js` by responsibility,
  remove the duplicated CSS blocks in `editor.css` and `settings.css`, and the unnecessary
  `!important`. Not in 4.3.0. **First thing after the release.** He evaluates one finished release at
  a time and wants the cleanup to follow the redesign, not ride along with this tag.
- Owner must verify (Windows, from the release candidate):
  1. Install from the `.exe` past SmartScreen (More info, Run anyway).
  2. Settings -> Engine: the row names the bundled Stockfish 19, not Stockfish 10.
  3. Paste a game and analyse: the depth beside the accuracy matches what the engine reported.
  4. Click through every move: the score sits beside its move in both columns, and the verdict icons
     match the evaluation bar.
  5. Import from Chess.com and Lichess with his own accounts: flags appear, search and the chips
     filter, "Search older games" pages back and Stop stops it, the account card keeps one rating.
  6. Arabic layout: switch language, check the sidebar, the import screen and the move list, and try
     Ctrl+F and Ctrl+O on an Arabic keyboard layout.
  7. With Windows "reduce animations" on, the app is calm; with it off, moves and cards animate.
  8. Library and Statistics on his machine: the list draws immediately and fills in.

## Post-handover round — his four faults, and the screen pass

He tested the 9:59pm candidate at 10:09-10:19pm and found four faults. All four are fixed on
`4.3.0`, one commit each, pushed as they landed:

- `c845f54` 7.5 — the Free board's three evaluation pills are gone (that Explorer only), and the
  per-move badge on the board carries the verdict icon and the score, with the book marker on book
  moves.
- `1f099c2` 7.6 — the board shook on every move because `#ln2` had only a `max-height` and the
  grid centres its columns: when the strip grew, the board moved. The strip has a fixed height.
- `8021ed8` 7.7 — the header chip was drawn from `SET.prof`, which only an import or the Statistics
  screen filled; boot now asks each saved account for its profile, the Statistics screen writes the
  live store instead of a module-level copy, and the pawn fallback takes the chip's size with a
  viewBox that leaves air under its base.
- `a3ef2d1` 7.9 — the board's evaluation bar keeps its rail, fill and half-way line and loses its
  8px vertical label, which was unreadable at 6px wide; the analysis screen keeps its own horizontal
  label above a wider bar.

Found by the screen-by-screen pass that followed (1280x985 and 1180x800, English and Arabic):

- `7a4b3ee` 7.8 — the book on the board badge was the disc sprite at 22% opacity, a pale blob at
  22px. The badge carries the open-book glyph itself now.
- `a5599f3` 7.10 — right after an import the chip fell back to the pawn until the next launch: the
  import answer carries the name and country, not the avatar. The import makes the same cached
  account refresh the Statistics screen does.
- `b2412b6` 7.11 — the analysis screen's side column had no height and no overflow while the page
  itself does not scroll there, so every verdict row below the fold was unreachable at both sizes.
- `51fdf90` 7.12 — the UI suite's twelve app boots measure 90.0s, exactly its file budget, so the
  file subtest was cancelled as a timeout while every test inside it passed. The budget is three
  minutes now, in `package.json` and in the coverage gate.

Sweep coverage so far: Home (40 imported games), Library, Statistics, Settings, Free board,
Game/analysis (loading and complete), the depth, delete-everything and paste dialogs, and the
keyboard shortcuts, at both sizes in both languages. There is one theme only: his spec item 6 asks
for a single theme, and the light one went in 4.0 (`5f44275`), not here.

Open:
- The coverage ratchet (94.71 against a 95.75 floor) cannot be measured on this box: the whole
  suite runs past the command window, so the gate now runs on the Linux leg of the build workflow,
  where it has time to finish.
- The game screen's engine-error state needs the engine made to fail on demand; not staged yet.
- `test/ui-regressions.test.js` boots the app once per test, twelve times, which is about three
  minutes on a two-core CI runner and past any budget that still catches a real hang. It wants
  splitting into two files so each has its own budget; until then the file budget is six minutes.

