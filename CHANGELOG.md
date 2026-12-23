# Changelog

## 4.3.0 - the release he could hand to someone

Everything here was reproduced in the running app before it was fixed and measured again after.
`PROGRESS.md` carries the same items with the commit, the measurement and what was left open.

### The engine is the engine again

- **The analysis runs on the bundled Stockfish 19**, not the in-page fallback. `initPool()` gave up
  after one failed `/api/info` and stayed on the slow web engine for the rest of the session; it now
  retries with backoff, resumes the interrupted analysis, and falls back only after the retries fail,
  with a bilingual notice and a Retry that returns to the native engine when it recovers.
- **The engine's name comes from the engine.** Settings printed two hand-typed strings, so a machine
  on the asm fallback read "Stockfish 10" and looked healthy. The name is the binary's own UCI
  `id name` now, and the analysis line prints no name until it has one.
- **The re-check pass got the depth it prints.** It ran on a flat `max(800, min(4000, 600*cores))` ms
  while the first pass at Max had 15000, so re-checked moves were judged shallower than the depth
  shown beside the accuracy. The budget rules live in `app/js/domain/budget.js` and are tested.

### The board and the move list

- **The white pawn stays in its square.** `animMove` scaled and blurred the piece and `.ghost` sat
  at `translate(-50%,-56%)`; the slide is a translate only and a piece's widest frame is exactly its
  square (1.000x, was 1.06x), with nothing painted outside the board.
- **Every move carries its verdict and its score**, in both columns at every width: the cell is
  drawn move, score, mark, so the score stays beside the move instead of following the mark's auto
  margin to the far edge.
- **The explorer has a redo** beside undo, disabled until a move has been taken back, and its own
  list carries the same icons and scores through undo and redo.
- **The summary card is a reading width on a maximised window** (780px, was a 1113px box with its
  content at one edge that read as an empty card).

### The import screen

- **Chess.com and Lichess import with flags.** The opponent's country flag rides on every card from a
  bundled flag set (`app/assets/flags/`, MIT flag-icons), loaded through a static route that serves
  one subdirectory under `assets|sounds|css|fonts`.
- **Search and filters.** A search box, time-class and result chips with live counts, and one Clear.
  The rules are pure (`app/js/domain/import-filter.js`) so they are held by tests.
- **Searching further back.** When nothing loaded matches, the list pages backwards itself, shows how
  far it has got, and has a Stop that takes effect at the next page boundary. A host that throttles
  is parked and retried rather than ending the import.
- **One state under the list.** An empty result used to stack three rows in one panel; the empty
  block now carries the way forward itself, with the searching line and Stop inside it.
- **The account rating no longer drifts.** Every page of the chess.com archive has a different game
  at the top of its slice and each one overwrote the card (1508 on arrival, 1445 after paging back).
  Only the first page sets it, and the client merges the profile instead of replacing it.

### Motion, keyboard and the Arabic layout

- **One motion system.** The app follows the operating system's reduce-animations setting, there is
  no second switch in Settings, and one-off animations are folded into the same rules.
- **Shortcuts match the physical key**, so Ctrl+F and Ctrl+O work on an Arabic layout, and Esc leaves
  a text field first.
- **The explorer's chip row renders at every height.** It was `hidden` and revealed only by a
  `@media(max-height:900px)` rule, so at any taller window the row did not exist.

### Faster first paint

- The library and the statistics screen draw in chunks: on a 6x-throttled CPU with sixty games, the
  library spends 36 ms in the click (was 69) and paints its first frame at 194 ms (was 239); the
  statistics screen is 90 ms (was 119) and 62 ms (was 86). The chunks are appended through the
  escaping helper, so the page's XSS fixture still holds.

### Left for after this release

- The refactor the spec allows - splitting `app.js` by responsibility, removing the duplicated CSS
  blocks in `editor.css` and `settings.css`, and the unnecessary `!important` - is deliberately not
  in 4.3.0. It is the first thing after the release.

## 4.2.1 - the recovery: it works, it moves, it is legible

Everything here was reproduced in a **packaged** build and re-checked there after the fix, by
driving the running window over the DevTools protocol (`scripts/health-check.js`). The 4.2.0
baseline of that gate was 27 checks, 15 passed, 2 warnings, **10 failed**; 4.2.1 is 28 checks,
27 passed, 1 warning, **0 failed**.

### Importing games works again

- **A host that answers with a redirect no longer kills the import.** The hop-by-hop allow-list
  asked for `redirect:'manual'`, but the server process was given Electron's `net.fetch`, which
  rejects that with *Redirect was cancelled*: every redirect became
  `502 {"error":"upstream","detail":"Redirect was cancelled"}`. The server now gets a
  `fetch`-shaped wrapper over `net.request` (`src/main/electron-fetch.js`), which reports each
  redirect so the allow-list can still check every hop. Confirmed against a real Windows PC's
  own network with `scripts/net-probe.js`.
- **The User-Agent names the app.** The server was built without its version, so every request
  said `ChessLens/0.0.0`. It now says `ChessLens/4.2.1 (+https://github.com/OmarDevelop7/Chesslens)`.

### The keyboard works on an Arabic layout

- Letters are matched by the physical key (`e.code`), not the character the layout types, so
  F, Ctrl+F and Ctrl+O work when the layout is Arabic. Named keys still match `e.key`.
- Esc leaves a text field first, so the shortcuts come back without clicking outside.

### Motion, and the reason there was none

- Four blanket rules - two of them `* { animation: none !important }` under
  `prefers-reduced-motion` - meant that when Windows reported "reduce" (Animation effects off,
  battery saver, remote desktop) the whole app went still, with no way to get motion back.
- One switch now: `<html data-motion="full|calm|off">`, with Settings -> General -> **Animations**
  (System / Full / Calm / Off). *System* resolves to **Calm** when the OS asks for reduced motion
  - fades and colour, nothing travels - and to Full otherwise. Full adds staggered card rise-in,
  card hover lift and button press.

### Settings and layout

- Back up / Restore no longer carry the row-label class, which pinned their labels 9px above the
  centre of the button.
- The FEN field may wrap instead of being cut sideways.
- The page title gets air before the first group label.
- 18 hard layout defects across 36 screens (2 languages x 3 widths x 6 screens) -> 0.
- A long player name ends in an ellipsis inside its library card.

### Move badges

- The flat discs are replaced by the kit's 3D sprite (11 symbols, gradient-based, inlined):
  *miss* and *blunder* are now two different colours, as are *best* and *excellent*. Sizes stay
  where they were (17 / 22 / 24 / 28), the text label stays beside the icon.

### The gate

- `scripts/health-check.js` drives the packaged app and is the gate; `docs/health-baseline.json`
  and `docs/health-after.json` are the two runs. `.github/workflows/health.yml` runs it on
  Windows, Linux and macOS.

## 4.2.0 - the interface release (tagged, never published)

4.2.0 was tagged but no release was ever published, so everything in this section arrives with
4.2.1. Someone coming from 4.1.0 gets both releases at once.

### Home, navigation and the frame

- A new accent, a navigation bar and cards drawn on it, in both languages.
- The header owns its height at the 560px window, and its second line breaks after the separator
  instead of wherever the width ends.
- The window's own controls sit on a surface when the page runs under them.
- The credit is the wordmark he chose - INSTINCT - in the app's own type, and the icon is its
  knight, with depth.
- One screen switch moves once instead of three times.

### The board screen

- The verdict table is both players in the chess.com shape: two figures and a mark, no label text.
- The transport stays above the dock at 420x560 in both languages, mirrors in Arabic, and its next
  button sits level with the other four.
- The editor board carries coordinates, the palette is one palette at every width, and the delete
  is red.
- The evaluation gauge's caption stays on its bar, and no dot sits on the axis.
- An accuracy bar, and a move in the move list you can click.

### Statistics

- The stats screen is a page, not a card inside a card. The account-games heading folds, and the
  box under it closes with it.
- The account card says 280 · ELO the same way on Home and on Stats, in both languages.
- The linked-account tiles take the width their container gives them, so large figures are not
  cropped.

### The engine and the analysis

- The engine gets the whole machine, and the depth budget buys the depth it was pretending to have.
  The depth ceiling is a real ceiling.
- The analysis refuses to judge a move it has no number for, and says so instead of showing a
  figure it does not have.
- The end-of-game sound fires once: the guard is the position, not a timer.

### Library, settings and the import

- A grouped-list rule, so the same list follows its class rather than the screen it is on.
- The Light switch keeps its promise and its place in the card.
- About: the keyboard shortcuts get their own heading.
- The import bar stays inside its card.

## 4.1.0

The code moved, the layout held, and the Arabic was rewritten. This release also rolls up 4.0.1
and 4.0.2, which shipped without entries of their own.

### 4.0.2 - the layout, at every width

- The board keeps its coordinates at every width, and the game screen holds together from the
  window's 420px minimum to the widest window: the dock sits under the board, the panels stack,
  and the board is sized from its own column rather than the window.
- The evaluation bar paints at 10px on its own track, and the panels survive a resize.
- The board editor's palette stays on screen at every width, and the empty tool drags.
- The header carries his own mark at every size.
- The game view's summary, mistakes and tools panels are reachable again.

### 4.0.1 - the README

- The macOS dmg is linked from the release again, and the download links point at the current
  release.

### The code, in modules

Nothing a user sees changes. The work is structure, and every step was checked against the same
screenshots and the same test suite.

- The renderer is ES modules: one entry script, explicit imports, and no window properties. The
  page loads one module tag instead of six scripts.
- The page's strings and the language live in `app/js/i18n/`.
- The judgement maths, the PGN parser, the position helpers, the opening lookup and the stats are
  pure modules under `app/js/domain/`, tested as they ship.
- The API layer, the library client, the engine files and the sound are services.
- The page's state has one home, `app/js/state/store.js`, with explicit setters for the values that
  are replaced.
- The opening book is data fetched after the first paint, so it no longer holds up boot.
- The server is `src/server/` (http, routes, engine, store, net, import) and the Electron main
  process is `src/main/`.
- CI runs the lint gate, the tests and the engine's checksum; the typecheck is a ratchet, and the
  count it was armed with is in `typecheck-baseline.json`.

### Fixed since the second review

- A PGN saved with a byte-order mark, or with no blank line between its headers and its moves, opens
  instead of being refused as invalid.
- Deleting a game whose file the system will not let go of (an antivirus or the Windows indexer
  holding it open) is reported and the game stays, instead of vanishing from the list and coming
  back on the next start.
- The backup is written a game at a time. Exporting a 5,000-game library peaked at 22MB of heap
  instead of 222MB, and the page streams it into the file instead of parsing and rebuilding it.
- The Stockfish build the installers carry is pinned by sha256 in the build workflow, and
  `npm run check-engine` fetches and verifies it rather than only looking for the file.

## 4.0.0

The design release: the interface is rebuilt in the language of a desktop app
rather than a web page, and every screen is drawn from the same tokens.

- **One window, drawn by the app.** A 40px header with the mark, the five
  destinations, the language switch and the window buttons; the board, the
  moves, the evaluation and the settings panel laid out as regions of one
  canvas instead of stacked cards. One dark theme, drawn from the tokens in
  app/css/tokens.css: the app has no light mode.
- **Both languages from one layout.** Arabic is a real right-to-left build of
  the same screens, not a mirrored afterthought: the board keeps its own
  orientation, the panels swap sides, and the window buttons stay on the
  physical right in both.
- **420x560 is a supported size.** The board, the transport dock and the
  result strip all survive at the window minimum in both languages, and the
  analysis panel scrolls inside its own column.
- **Board coordinates back on the board.** Rank and file labels sit inside the
  board's edge, above the squares, in the square's opposite tone, so they read
  in both orientations.
- **Chess.com import survives a dead month.** chess.com answers 404 with an
  internal-error body for single months of large accounts; the import skips
  that month and keeps the rest instead of failing as "not found".
- **The native engine gets a real budget.** A cold Stockfish 19 can take more
  than seven seconds to answer `uci`; the five-second budget made the app fall
  back to the slower in-page engine on some launches. The engine now boots in
  the background and the window never waits for it.
- **The library header counts the library.** It said "0 games" above six rows
  and never moved after an import.
- **A build without the engine fails instead of shipping.** `npm run dist` on a
  fresh clone used to produce an installer with no engine and no error.
- **One copy of the import logic.** `implib.js` was duplicated inside
  `app/index.html`; the page now loads the one file the server also uses.
- **No debug hooks in the shipped page**, and `PUT /api/settings` with the
  wrong shape answers 400 instead of 500.

## 3.2.2

- On the game screen at window widths of 761 to 960, the board is now held to the window height as well as the width. In 3.2.0 and 3.2.1 it was sized from the width alone, so on a wide, short window the bottom ranks ran under the dock and the navigation, or past the window. The plates and the dock now end where the board ends, and the stack is centred.
- The linked-account tiles on the statistics screen use one shared value size, taken from the widest value, so the six tiles read as one set. A value that is still too wide for its tile shrinks instead of being cropped.

## 3.2.1

- The linked-account tiles on the statistics screen no longer crop large numbers. A rating or game count that is wider than its tile now shrinks to fit inside it; values that already fit keep the full size.

## 3.2.0

The design release: every screen rebuilt on one system, and the app now works at
the smallest window it allows.

**The board screen**
- One board object everywhere: coordinates in a gutter outside the frame, the
  best move in the plate instead of a row of its own, the board as the slack
  absorber so the screen fits any window height.
- A layout of its own at the window's minimum, 420x560: the summary bar slims to
  a handle with the two accuracies and the verdict on the move you are on, and
  the board keeps 274px. Nothing is covered, and the page itself does not
  scroll in the narrow game view; the open sheet scrolls inside itself. At this
  height the evaluation gauge sits in the board frame's own top edge, the one
  place with room for it, rather than across the player plate above.
- The narrow game screen is a sheet: the board holds still, the analysis pulls
  up over it and scrolls inside itself.
- Transport controls disable what has nowhere to go, and a disabled control now
  reads as present and inert (4.9:1) instead of absent (2.2:1).
- The editor gets one dock at the board's bottom edge.
- The dock holds its own controls at every width: the button boxes fit inside
  it, so nothing is clipped and the current-move card is no longer sliced.
- The rank gutter is part of the board's width at every size, so the digits
  are never pushed out of the column; at 420x700 and 420x860 they were gone.
- The horizontal gauge drops the dead-level hairline built for the vertical
  capsule, so it reads as one solid bar with a clear fill boundary.

**Library**
- Records on a shelf: one edge, aligned rows, accuracies as data.
- Newest save first, with the game's own date as the tiebreak.
- Dates read 12 أكتوبر 2026, not 2026.10.12.
- In a narrow window the delete moves into a per-card menu; wide windows keep
  the hover delete.

**Stats and settings**
- Both are pages, not a card holding cards. Figures are one row of equal tiles.
- Empty states say nothing to show rather than showing a skeleton that never
  loads.
- Settings is one list with the same controls as the rest of the app.

**Language**
- Modern Standard Arabic across the app, including the nine verdicts.
- Time controls say رابيد، بليتز، بوليت، كلاسيك، يومي instead of the API's
  English keys.
- Eight places where the Arabic and the English said different things now say
  the same thing.

**Accuracy**
- Played moves are scored individually now. The desktop analysis endpoint took
  `searchmoves` as an array while the renderer sends a UCI string, so the
  filter was dropped without a word and every played move was scored from the
  position it was played from rather than from the move that was played. The
  accuracy figure, the mistake counts and the phase breakdown all read from
  that score, so all three now come from the move that was actually played.
- An analysis stored before this release will read differently if it is re-run.
  Its numbers were computed from the position, and a re-analysis usually scores
  the same game lower. Nothing stored is rewritten: open the game and re-run
  the analysis to refresh it.
- A move whose score is missing is unknown, not zero: the zero fallback made a
  move that walks into mate read as free. It is filled from the board when the
  move ends in checkmate, and left unknown otherwise.
- A book move that hands over mate is no longer called book, and the opening
  list no longer carries the Fool's Mate line ("f3 e5 g4 Qh4"). The list is
  3864 lines now instead of 3865.
- Signed numbers stay intact inside Arabic prose.

**Reliability**
- No window height removes content.
- The analysing card is as tall as what it has to say and expands as a
  transition; the page below rides up once.
- A numbered move pair is numbered once.
