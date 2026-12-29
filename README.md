# ChessLens

**Free, open-source chess game analysis for your PC, powered by the native Stockfish 19 engine.**

[![Build desktop app](https://github.com/OmarDevelop7/Chesslens/actions/workflows/build.yml/badge.svg)](https://github.com/OmarDevelop7/Chesslens/actions/workflows/build.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)

ChessLens takes a game — imported from Chess.com or Lichess, pasted as a PGN, or set up by hand — runs it through Stockfish on every position, and tells you where the game turned: accuracy for both players, every move rated from *Brilliant* to *Blunder*, the best move you missed, and a plain-language explanation of what the mistake cost. Analyses are saved automatically, in an encrypted library on your own machine.

There are no accounts, no uploads and no servers in the middle. Everything runs on your computer.


![ChessLens game analysis](docs/screenshots/analysis.png)

## Contents

- [Features](#features)
- [Download and install](#download-and-install)
- [Run from source](#run-from-source)
- [Build the installer](#build-the-installer)
- [How it works](#how-it-works)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Configuration](#configuration)
- [Data and privacy](#data-and-privacy)
- [Licence and credits](#licence-and-credits)

## Features

**Game analysis**

- Native Stockfish 19, multi-threaded, two principal variations per position, up to 30 plies deep.
- Accuracy score for both players, using a win-probability model rather than raw centipawns.
- Every move classified: Brilliant, Great, Book, Best, Excellent, Good, Inaccuracy, Mistake, Blunder.
- Book moves detected against the bundled Lichess openings database, so the opening is named and left unjudged.
- Eval bar and eval graph for the whole game; the engine's best move is drawn as an arrow on the board.
- A plain-language reason for each serious mistake: what the move allowed, what it missed, how far the evaluation dropped.
- Key moments: the biggest swings in the game, one click away.
- Expected-line preview: step through the engine's continuation without leaving the game.

**Getting games in**

- Import by username from **Chess.com** or **Lichess**, with player ratings, avatars, time control, result and opening, plus older games on demand.
- Paste a single PGN, or drop in a whole PGN export and pick the game you want.
- Upload a `.pgn` file from disk.

**Working on your chess**

- **Explore ("What if?")** — try any move from any position and watch the evaluation change.
- **Board editor** — build a position by dragging pieces, load or copy a FEN, then play it out against the engine.
- **Train on your mistakes** — ChessLens turns the blunders in a game into exercises: find the better move, get a hint, or skip.
- Copy an annotated PGN back out, with evaluations and move classifications attached.

![ChessLens board editor](docs/screenshots/board-editor.png)

**Library and statistics**

- Every analysis is saved automatically and searchable by player or opening.
- Account statistics for Chess.com and Lichess: ratings per time control, win/draw/loss, win rate.
- Statistics for the games you analysed here: average accuracy, accuracy trend, mistakes by game phase, results by opening.
- Back up your library to a JSON file, and restore it on the same or another machine.

**The app itself**

- Arabic and English interface, right-to-left layout included, drawn from one set of design tokens in one dark theme.
- Four board colour schemes, move sounds (replaceable with your own files), and volume control.
- Native window with no browser chrome; the UI is the same on any desktop size.

![ChessLens home screen](docs/screenshots/home.png)

## What's new in 4.3.0

The build after the audit: every fault reported from the running app, fixed and re-measured in the
running app, plus the motion pass. The full list, one line per item, is in
[`docs/release-notes/v4.3.0.md`](docs/release-notes/v4.3.0.md).

- **The volume control paints its fill again.** Its custom property was registered as non-inheriting, so the track never saw the slider's value.
- **A capture ring sits on the piece it belongs to.** The ring is drawn in the piece's own SVG at the glyph's own centre, so it is concentric with every piece at every board size.
- **A cancelled search stays cancelled.** Stopping the engine used to be read as a crash: an error, a fresh pool, and the same search started again.
- **Deleting the game you have open no longer throws.** It cleared the open game by assigning to an imported binding, which is a runtime error in a module.
- **The import list analyses the game on the row.** A row carried its position in the filtered list and the click read that position out of the full import.
- **Motion everywhere, on the compositor.** Every screen has its own arrival: rows, cards, bars, squares and dialogs animate on transform and opacity only, so nothing on the page forces a layout pass per frame.
- **Smaller fixes**: one loader at two sizes, the low-memory switch answering in place, the accuracy card saying what it is waiting for.

## What's new in 4.2.0

The audit release: what a full read of the code found, fixed. Nothing a user sees was meant to
change, and every change to the page was checked against the same screenshots - 64 of them, at four
widths in both languages, including the game view on all three of its tabs.

- **The page is out of its monolith.** `app/app.js` went from 2,081 lines to 1,437. The board
  drawing, the library, the statistics, the settings and the import screens are modules under
  `app/js/`, each with its own state and an explicit list of what it takes from the page. The game
  panel stays in `app.js` with the analysis pipeline it calls into, on purpose: it reads the open
  game, the judgements and the row on screen on nearly every line, and moving it would have meant
  either casts that lie about null or a second owner for the analysis state.
- **Markup goes through one escaping helper.** `html` escapes every interpolation and `raw()` is the
  deliberate way past it. Fifty-two direct `innerHTML` writes in `app.js` were 30 by the end of the
  extraction, the rest held by a fixture that fails if the number goes up.
- **The layout is CSS, not a timer.** The page ran a 400 ms interval and wrote the board's size
  inline with `!important`, overwriting the stylesheet with the number it already had. The interval
  is gone and the board is sized by the stylesheet; measured at 420x560, 860x800, 1070x800,
  1180x800 and 1920x1080 in both languages, it comes out at exactly the same size.
- **Every gate is a ratchet.** Lint (313 warnings), the typecheck (436 diagnostics), Prettier on the
  files the branch touches, and line coverage (95.85%) all fail when their number goes up, and the
  numbers only come down.
- **A skipped engine test fails where an engine is required.** Eleven tests used to skip themselves
  when there was no binary, which is every CI job except one. `CL_REQUIRE_ENGINE=1` turns the skip
  into a failure and the engine job sets it.
- **The macOS build is opened.** It was the one platform that shipped without anyone launching the
  installer; it now runs the same packaged smoke as Windows and Linux.
- **The engine's search line is tested where it is written.** `searchmoves` with more than one move
  was sent comma-separated, which Stockfish reads as one move it does not know - so a restriction to
  two moves restricted nothing. A fake child process reads the line now, and the real-engine test
  gained the two-move case.
- **The store's integrity.** A game file whose contents belong to another game is refused; the
  ciphertext is bound to its role and id (v2, with v1 still read so an existing library opens); the
  temp file is fsynced before the rename; and the wipe needs the word in the request body.
- **The network layer stops at the cap instead of after it.** Bodies are streamed and aborted at the
  ceiling, redirects are followed by hand so each hop is checked against the allow-list before it is
  requested, and the user agent names the app and its real version.
- **Electron did not move.** The audit proposed the current major; the app's packaged build was
  verified on 33.4.11 (Node 20.18.3, Chromium 130) and the upgrade is its own piece of work with its
  own risk, so it is not in this release.

## What's new in 4.1.0

The code moved, the layout held at every width, and the Arabic was rewritten. This release also rolls up **4.0.1** and **4.0.2**, which shipped without notes of their own.

- **The app is modules.** The page's logic is split into named files under `app/js/` - the judgement maths, the PGN parser, the position helpers, the opening lookup and the statistics as pure domain modules, plus services for the API, the library, the engine files and the sound - and the server into `src/server/` (http, routes, engine, store, net, import) with the Electron main process in `src/main/`. Nothing a user sees was meant to change, and every step was checked against the same screenshots and the same test suite.
- **The layout holds at every width.** The board keeps its coordinates from the 420px minimum to the widest window, the dock sits under the board when there is no room beside it, the panels stack instead of clipping, and the board is sized from its own column. The board editor's palette stays on screen at every width.
- **Modern Standard Arabic.** Forty-two Arabic strings were rewritten across the screens and the move verdicts: most were Egyptian colloquial brought to Modern Standard Arabic, and the rest were clarity, such as the new-library button naming the library instead of saying "the old one". Eight places where the Arabic and the English said different things now say the same thing.
- **The Arabic layout, on the board screen.** The board keeps its own orientation, the panels swap sides, and the window buttons stay on the physical right in both languages.

![ChessLens in Arabic](docs/screenshots/analysis-ar.png)

- **Since the second review.** A PGN saved with a byte-order mark, or with no blank line between its headers and its moves, opens instead of being refused. Deleting a game whose file the system will not let go of is reported and the game stays. The backup is written a game at a time, so exporting a 5,000-game library peaks at 22MB of heap instead of 222MB. The Stockfish build the installers carry is pinned by sha256 in the build workflow.
- **Everything from 4.0.2 and 4.0.1**, which this release supersedes.

## What's new in 4.0.0

The design release. Every screen was rebuilt in the language of a desktop app rather than a web page, and drawn from one set of tokens.

- **One window, drawn by the app.** A slim header carrying the mark, the five destinations, the language switch and the window buttons; the board, the moves, the evaluation and the settings arranged as regions of one canvas instead of a stack of cards. One dark theme, drawn from the design's tokens.
- **Arabic is a real layout, not a mirror.** Right-to-left across every screen, with the board keeping its own orientation and the window buttons staying on the physical right in both languages.
- **420x560 is supported.** The board, the transport controls and the result strip all survive at the window minimum in both languages, and the analysis panel scrolls inside its own column.
- **Board coordinates back on the board**, above the squares and readable on both square colours, in both orientations.
- **Import survives a dead month.** chess.com answers 404 for single months of large accounts; that month is skipped and the rest of the account imports instead of the whole import failing as "not found".
- **The native engine gets a real budget.** A cold Stockfish 19 can take more than seven seconds to answer; the engine now boots in the background and the window never waits for it, so a slow first launch no longer falls back to the slower in-page engine.
- **The library header counts the library**, and a build without the engine now fails instead of shipping an installer that cannot run it.

## What's new in 3.1.0

The release after the 3.0.3 review: the seven things that came back from it, plus the findings from a full read of the code.

- **Arrows and square marks on the board.** Right-drag from one square to another to draw an arrow, and the same drag on an existing arrow takes it away. Right-click marks a square, right-click again clears the marks. Arrows and marks belong to the position they were drawn on, so stepping through the game brings each one back with its move, and they are drawn in orange over the pieces.
- **The board reads as a board, not a card.** Pieces carry a soft contact shadow and sit slightly inset in their squares, so they read as objects resting on the board instead of flat vectors printed on it. The board's frame is a hairline and its corners are square-ish, and the lifted cream plate that used to sit behind it is gone. The colours are untouched: #EBECD0 and #739552.
- **A new mark.** The lens is gone. The app now carries a solid knight silhouette on transparency, rebuilt at every size it is used: 44px in the header, 96px in the hero, the 512 master, the favicon, and the window, taskbar and installer icons. The wordmark stays.
- **No native controls left in the interface.** Engine speed is a custom listbox that names each level and shows its time budget and depth, with a tick on the current one. The import source switcher is a segmented control sized to its labels. The volume slider has a filled track, a proper knob and its value on screen while you drag it.
- **Checkmate has a sound.** The ending sound was only wired for draws, and the mate tone sat at 90 Hz, which laptop speakers do not reproduce. Checkmate, stalemate and draws each fire their own ending now, in the audible range.
- **Data safety.** Backup now carries every game's PGN and analysis, including games you never opened in that session; it used to export the stripped library index and still report success. Restore accepts the app's own backups, refuses entries the app cannot render, and says how many it skipped. A key file that cannot be read is no longer mistaken for a missing one and overwritten: the library is left alone, the app says it is running read-only, and it recovers from the backup copy. Delete and wipe no longer report success when the write failed.
- **From the code read.** The engine cache key includes the time limit, a dead worker is rejected instead of spinning forever, a second Analyze says one is already running, PGNs written with 0-0 and games from a [FEN] header are accepted, an invalid [FEN] says so instead of throwing, the board editor keeps the en passant target through a FEN round trip, a multi-game file is split into every game rather than only the first, statistics say when there is no connection instead of spinning, the promotion picker no longer swallows the Escape key, accuracy volatility weights are aligned, and the signature line survives a settings change.
- **Everything from 3.0.3, 3.0.2, 3.0.1 and 3.0.0**, which this release supersedes.

## What's new in 3.0.3

Four fixes, found by sweeping the screens the 3.0.2 review had not covered. Nothing else changed.

- **Try-a-move works at the default window size.** The mode's controls - the note, Back to game, Undo, Reset, and the engine's lines - lived in a box that was hidden below 900px of window height, and the default window is 800. The mode switched on with nothing on screen to say so and no way out except the Escape key. The box now stays visible while the mode is on, which also restores the Hint and Skip buttons in the practice exercises.
- **The Board tab gets the 3.0.2 board.** The lifted panel and the board's inset shadow were still scoped to the game screen, so the board sat flat on the Board tab. Both now apply everywhere the board appears.
- **Disabled buttons look disabled.** A disabled primary button was the live green at half opacity, which in the light theme is white text on pale green and reads as unfinished rather than unavailable. Disabled buttons are now a neutral chip with muted text in both themes. It matters most while a game is being analysed, where that button sits on screen for the whole run.
- **A centre tick on the eval bar.** Dead level is exactly half the bar, so it now carries a hairline: light above, dark below, so it reads against both the white fill and the dark track. A close game can be read at a glance instead of by measuring where the fill stops.
- **Everything from 3.0.2, 3.0.1 and 3.0.0**, which this release supersedes.

## What's new in 3.0.2

- **The logo is clean at every size.** The mark carried a dark contour that came from the 2.2.2 alpha cut: the artwork's pale rim had been pushed into semi-transparency, which exposed the shading just inside it as a ~1px near-black edge. All sizes are now rebuilt from the same 512 master with the rim recoloured from the interior, so the outline is gone at 44px in the header and at 512px in the app icon.
- **Real depth, decided once.** One set of surface levels, one shadow scale and one gradient rule, applied to every screen: the board sits on a lifted panel with a cast shadow, cards and panels are layered above the page, the hero band carries its own light, and primary actions have a lit top edge.
- **The board is the biggest thing on the game screen.** The header band, player rows and controls were slimmed so the board wins the window: 408px at the default 1180x800, up from 375. Pieces carry a contact shadow so they sit on their squares rather than over them.
- **Windows-style window controls, in both languages.** Close, maximise/restore, minimise, reading inward from the right edge, drawn with the app's own icons, and pinned left-to-right so Arabic does not mirror them.
- **Backend hardening.** An oversize request body is answered with 413 instead of a dropped connection, malformed JSON with 400 instead of 500, settings reject prototype keys, and a library write retries when Windows holds the file open.
- **Everything from 3.0.1 and 3.0.0**, which this release supersedes.

## What's new in 3.0.1

- **Moves carry a short motion blur.** The piece smears as it travels and is sharp the moment it lands, on the same 190ms slide, at no measurable cost in frames.
- **Everything from 3.0.0**, which this release supersedes: accuracy rebuilt, the design system, the board feel, the engine status and retry, the whole-game time budget, the library index, and the Arabic layout.

## What's new in 3.0.0

- **Accuracy rebuilt.** Every move is judged from the side that played it, against the best move in that position, using Lichess's published win-probability method. A game that was lost cannot come out at 100% any more, and the move that sealed the loss is named at least a mistake.
- **A design system, not a reskin.** One radius scale, one type scale, both themes driven by tokens, and the same empty state, card and row everywhere. Home, library, stats, settings and the game screen were each rebuilt against what the screen is for.
- **The board reads like the site you know.** Legal-move dots, last-move highlight, drag or click to move, a promotion picker that waits for your choice, coordinates outside the board, and the eval bar flush against it.
- **The engine tells you what it is doing.** Name, threads and hash next to the depth control; if the desktop engine cannot start, the app says so and offers a retry instead of quietly switching to the slower in-page engine.
- **A whole game has a time budget.** A long game at the Deep setting used to run for ten minutes; the first pass now divides a four-minute wall clock across the positions.
- **The library loads as an index.** Opening the app no longer parses every game you have ever analysed; a game's moves and evaluations are fetched when you open it.
- **Arabic is a first-class layout.** Right-to-left everywhere including the board column, with an AR | EN switch in the header.

## Download and install

The current version is **4.3.0**. The newest published release is [v4.2.1](https://github.com/OmarDevelop7/Chesslens/releases/tag/v4.2.1);
4.3.0's installers are attached to its own release when that release is published. Every release is
listed on the [Releases](https://github.com/OmarDevelop7/Chesslens/releases) page.

| Platform | File |
| --- | --- |
| Windows 10/11 (x64) | [`ChessLens.Setup.4.2.1.exe`](https://github.com/OmarDevelop7/Chesslens/releases/download/v4.2.1/ChessLens.Setup.4.2.1.exe) |
| macOS (Apple Silicon and Intel) | [`ChessLens-4.2.1.dmg`](https://github.com/OmarDevelop7/Chesslens/releases/download/v4.2.1/ChessLens-4.2.1.dmg) |
| Linux (x64) | [`ChessLens-4.2.1.AppImage`](https://github.com/OmarDevelop7/Chesslens/releases/download/v4.2.1/ChessLens-4.2.1.AppImage) |

Windows: run the installer and choose where to install. macOS: open the `.dmg` and drag ChessLens into Applications. Linux: make the AppImage executable and run it.

```bash
chmod +x ChessLens-4.2.1.AppImage
./ChessLens-4.2.1.AppImage

On Ubuntu 22.04 and newer an AppImage needs FUSE 2, which those releases no longer install by
default: `sudo apt install libfuse2`. Without it, run the same file with
`./ChessLens-4.2.1.AppImage --appimage-extract-and-run`, which unpacks it to a temporary folder
instead.
```

Every installer ships with the official Stockfish 19 binary for that platform bundled inside, so there is nothing else to download.

The installers are not code-signed, so Windows SmartScreen and macOS Gatekeeper will ask you to confirm the first launch. Every release also publishes a `SHA256SUMS.txt`, so you can check that the file you downloaded is the file that was built:

```bash
sha256sum -c SHA256SUMS.txt
```

 That is expected: choose *More info* then *Run anyway* on Windows, and open the app from the Finder's context menu on macOS if Gatekeeper blocks the first double-click.

Builds are produced by the **Build desktop app** workflow, which runs on every `v*` tag and can also be started by hand from the [Actions](https://github.com/OmarDevelop7/Chesslens/actions/workflows/build.yml) tab. A manual run leaves the same installers in that run's *Artifacts* section.

## Run from source

Requires [Node.js](https://nodejs.org/) 20 or newer; 22 is what CI runs and what the workflows pin.

```bash
git clone https://github.com/OmarDevelop7/Chesslens.git
cd Chesslens
npm install
```

Put a native Stockfish binary at `engine/stockfish.exe` (Windows) or `engine/stockfish` (macOS/Linux), then:

```bash
npm start
```

Grab a binary from the [official Stockfish releases](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19). If you skip this step the app still runs — it falls back to the WebAssembly engine that is built into the UI, at a lower depth.

`npm run serve` starts the same app's local server without the Electron window, which is handy for debugging in a normal browser.

## Build the installer

```bash
npm run dist               # electron-builder for the current platform, output in dist/
```

Or run the **Build desktop app** workflow from the Actions tab; push a tag like `v4.3.0` and the installers are attached to a GitHub Release as well.

The workflow downloads the official Stockfish 19 universal build for each platform, drops it into `engine/` and packages it next to the app. A separate job then opens the packaged build and analyses a game through it, so an installer that cannot start its own engine fails the build instead of reaching a download page.

## How it works

The desktop app is a thin Electron shell around a local web app:

1. `main.js` (the Electron main process, in `src/main/`) starts an HTTP server bound to `127.0.0.1` and opens a sandboxed window pointed at it.
2. `src/server/index.js` serves the UI, keeps an encrypted library on disk, and drives native Stockfish processes over UCI, handing the engine's analysis back to the page. The routes, the engine pool, the store and the network live beside it under `src/server/`.
3. `src/server/import/normalize.js` turns Chess.com and Lichess API responses into a common game list, so the UI does not care where a game came from. The page loads the same file as `/implib.js`.

The renderer has no Node access: it talks to the server over HTTP with a token generated at every launch.

## Keyboard shortcuts

In the game view:

| Key | Action |
| --- | --- |
| `←` / `→` | Previous / next move |
| `Home` / `End` | Start / end of the game |
| `f` | Flip the board |

## Tech stack

| Layer | What it uses |
| --- | --- |
| Interface | Hand-written HTML, CSS and JavaScript in a single page (`app/index.html`) — no framework, no bundler |
| Chess rules, PGN | [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), inlined |
| Analysis engine | Native [Stockfish 19](https://github.com/official-stockfish/Stockfish) over UCI, with the [stockfish.js](https://github.com/nmrugg/stockfish.js) WebAssembly build as a fallback |
| Openings | Lichess `chess-openings` data (CC0), inlined |
| Desktop shell | [Electron](https://www.electronjs.org/) 33 with `electron-builder` 25 |
| Local API | Node's built-in `http` module — no Express, no runtime dependencies |
| Packaging | GitHub Actions on Windows, macOS and Linux runners |

## Project structure

```
ChessLens/
├── app/
│   ├── index.html          the page: markup, the sprite sheet, and one module tag
│   ├── app.js              the app logic that has not moved yet (board, game view,
│   │                       analysis flow, screens, engine)
│   ├── clui.js             the game screen's frame (rail, columns, panels)
│   ├── css/                tokens, base, layout, one file per screen
│   ├── js/
│   │   ├── main.js         the bootstrap: the observers that re-fit the screen, the opening book fetch
│   │   ├── state/store.js  the page's state, with one owner per value
│   │   ├── domain/         judge, pgn, fen, openings, stats, the verdict labels - pure, no DOM
│   │   ├── board/          the board's geometry and the board as it is drawn
│   │   ├── views/          the library, statistics, settings and import screens
│   │   ├── services/       api, library-store, engine-files, sound
│   │   ├── ui/             dom helpers, icons, toast, avatar, chrome, engine note
│   │   ├── i18n/           every user-facing string, and the language
│   │   └── util/           the error describer, the date and rating formatters
│   ├── data/openings.json  the opening book, fetched after the first paint
│   ├── vendor/chess.js     the vendored chess rules (unmodified)
│   ├── engine/             the two Stockfish builds the page falls back to, fetched
│   │                       only when the bundled engine cannot start
│   ├── fonts/              Inter and Vazirmatn, bundled, so the app never reaches for a font
│   ├── assets/             logo and favicon
│   └── sounds/             move, capture, castle, check, promote, checkmate,
│                           draw, stalemate, correct, wrong (.mp3)
├── main.js                 Electron main process
├── eslint.config.mjs       the lint gate CI runs
├── tsconfig.json           the typecheck, a ratchet over typecheck-baseline.json
├── types/                  the one global declaration the page needs
├── src/
│   ├── main/               window, lifecycle, engine path
│   └── server/
│       ├── index.js        start(), wiring
│       ├── http/           router, static, csp, headers, auth, errors
│       ├── routes/         analyze, library, settings, import, info
│       ├── engine/         the UCI line reader, the pool, retries
│       ├── store/          crypto primitives, the library on disk
│       ├── net/            the two allow-listed hosts, with the retry ladder
│       └── import/         normalize.js, served to the page as /implib.js
├── engine/                 native Stockfish binary goes here (downloaded at build time)
├── test/                   node:test suite - npm test
├── scripts/
│   ├── bench.js            measures startup, save cost and memory on a library of any size
│   ├── verify-library.js   checks a library folder without opening the app
│   ├── smoke-packaged.js   opens the built app and analyses a game through it
│   ├── check-engine.js     fetches the engine and verifies its sha256 before packaging
│   ├── typecheck-gate.js   fails when the typecheck count goes up
│   ├── lint-gate.js        the same ratchet for lint warnings
│   ├── format-gate.js      Prettier over the files the branch changes
│   ├── coverage-gate.js    fails when line coverage falls below its floor
│   ├── screenshot-sweep.js photographs every screen at four widths in both languages
│   └── layout-measure.js   measures the board and its gutters at the spec's five viewports
├── build/                  installer icon
├── docs/                   design system, UI migration notes, screenshots
└── .github/workflows/
    ├── ci.yml              lint, typecheck, tests, and the engine's checksum
    └── build.yml           tests, then builds Windows/macOS/Linux installers
```

Restoring a backup sends the whole file in one request, and the server refuses a body over 24MB -
about 40,000 games. A larger library still backs up; it just cannot be restored in one call yet.

The analysis screen has a progress region whose plumbing exists and is not wired to anything on
screen: the page draws it and nothing fills it. It is listed here rather than fixed, because the
screen it belongs to is the one the next design pass replaces.

The library lives in the app's user-data folder: `index.enc` (the list the app opens with),
`games/<id>.enc` (one game each), `settings.enc` and `key.bin`. A save writes one game and the
index, never the whole library, and a library from an older version is migrated on first start
with the old file kept aside.

## Configuration

![ChessLens settings](docs/screenshots/settings.png)

The app is configured from its **Settings** screen: language, board colours, sound and volume, the analysis depth and the low-memory switch, your Chess.com and Lichess usernames, library backup and restore, and library reset.

The local server reads a few environment variables, which is handy when running `npm run serve` by hand:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8765` | Port for the local server (always bound to `127.0.0.1`) |
| `ENGINE_PATH` | `engine/stockfish` | Native engine binary to launch |
| `CL_DATA` | OS user-data folder | Where the encrypted library lives |
| `CL_UP_CHESSCOM` | `https://api.chess.com` | Upstream for Chess.com imports |
| `CL_UP_LICHESS` | `https://lichess.org` | Upstream for Lichess imports |

## Data and privacy

- Your library is a folder in the app's data folder: `index.enc` (the list the app opens with), `games/<id>.enc` (one game each, so a save writes one game and never the whole library) and `settings.enc`, all encrypted with AES-256-GCM. `key.bin` holds the key beside them, encrypted by the operating system's credential store where there is one. On a Linux system with no credential store the key is written unencrypted; Settings says which of the two you have instead of assuming.
- The local server listens only on `127.0.0.1`, requires a per-launch secret token on every API call, rejects requests whose `Host` or `Origin` do not match, and will only talk to Chess.com and Lichess.
- The renderer runs sandboxed with context isolation, a strict Content-Security-Policy, no Node integration, and all permission requests denied.
- Imports call the public Chess.com and Lichess APIs from your machine. Nothing is sent anywhere else.

## Licence and credits

ChessLens is released under the **GNU General Public License v3.0 or later** — see [LICENSE](LICENSE). Because it bundles Stockfish, the source has to stay open; that is the point.

- **Stockfish** — GPL-3.0, © the Stockfish developers.
- **stockfish.js** (WebAssembly build) — GPL-3.0, © Nathan Rugg and contributors.
- **chess.js** — BSD-2-Clause, © Jeff Hlywa.
- **Staunty chess pieces** — CC BY-NC-SA 4.0, by sadsnake1. Non-commercial use only; replace them before any commercial use.
- **Openings** — Lichess `chess-openings`, CC0.
- **Icons** — [Lucide](https://lucide.dev/), ISC. **Fonts** — [Inter](https://github.com/rsms/inter) and [Vazirmatn](https://github.com/rastikerdar/vazirmatn), both SIL OFL 1.1. The licence texts ship with the app.

See [NOTICE.md](NOTICE.md) for the full third-party notice.

ChessLens is not affiliated with, endorsed by, or sponsored by Chess.com or Lichess.
