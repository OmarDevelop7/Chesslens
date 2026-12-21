# Recovery report - 4.2.0 -> 4.2.1

Gate: `node scripts/health-check.js --bin dist/linux-unpacked/chesslens`, a packaged Electron
33.4.11 build driven over the DevTools protocol. Baseline and final runs are committed
(`docs/health-baseline.json`, `docs/health-after.json`). **Linux only**: Windows and macOS cannot
be built or driven from this machine; `.github/workflows/health.yml` runs those legs on CI.

| Finding / WP | Status | Commit | Health-check lines flipped | Notes / risks |
|---|---|---|---|---|
| WP0 safety net | done | b2cd910 | baseline: 27 checks, 15 passed, 2 warnings, **10 FAILED** (matches the kit) | tag `pre-recovery`, branch `recovery/4.2.x`, npm scripts, CI job |
| R1 transport | done | 3ff3bf3 | `import: lichess (the host answers with a redirect first)` FAIL->PASS; same for chess.com | `src/main/electron-fetch.js` over `net.request`; allow-list untouched. Confirmed on the owner's own Windows network by `net-probe` (probe ran Electron 45.8.2, not the shipped 33.4.11) |
| R2 version / UA | done | 415780e | `import: the User-Agent names the real app version (not 0.0.0)` FAIL->PASS | UA is `ChessLens/<version>`; the probe shows the string is not refused (the one 429 is a burst on one lichess endpoint) |
| R3 visible errors | **not done** | - | - | the page still shows "The import stopped short" keyed by code only; `detail` never reaches the screen |
| WP1 diagnostics | **not done** | - | - | Connection check and the rotating log are not built |
| R5/R6 keyboard | done | b22ca00 | Arabic F, Arabic Ctrl+O, Arabic Ctrl+F FAIL->PASS; `Esc leaves a text field` WARN->PASS | letters match `e.code` |
| WP2 registry / key tester / win focus | **not done** | - | - | the Settings shortcut list is still hand-written |
| R4 motion | done | 4dd7770 | `a library card reacts when the pointer is on it`, `reduced-motion does not switch off every animation`, `Settings has an Animations control`, `choosing "Full" still animates` FAIL->PASS | one switch on `<html data-motion>`; System -> Calm when the OS asks for reduced motion |
| WP3 signature motions | **not done** | - | - | count-up numbers, filling rings, eval-bar easing, piece slide, badge pop, toast/dialog, skeleton |
| WP5 settings spacing | done | 84f89a0 | `no layout defects across 36 screens` 18 -> 0 hard defects | `.btw` buttons, FEN wrap, title air |
| WP5 danger zone + wipe check | **not done** | - | - | no separate danger-zone card; no 400/200 confirm check |
| WP4 badges | done | d73449f | layout still 0 hard defects; library/console PASS | 35 `svg.bdg` in the running game screen, ten kinds at 28x28, screenshot inspected |
| WP6 library | **not done** | - | - | toolbar sort/filter, grid/list, mini-board, result pills, week headers, undo |
| WP7 stylelint ratchet | **not done** | - | - | |
| WP8 release | prepared, not published | af328d6 | full run at 4.2.1: 28 checks, 27 passed, 1 warning, 0 failed | no tag, no push, no publish |

## What the import does with a 429 today

`src/server/net/upstream.js` retries three times with a backoff of 800 / 2500 / 6000 ms, honours
`Retry-After` when offered (capped at 30 s), then fails the request with `rate_limited`.
chess.com's month-by-month walk catches per month and skips it (`normalize.js`), so one throttled
month does not lose the import. lichess is a single ndjson call, so a 429 there fails the whole
lichess import - after the retries - and the page then shows the generic box, which is the R3
finding again.

## The one remaining warning

Six headings sit 4px above the next line instead of >=4px (`no-air-under-heading`, e.g. Board
"Free board" / "Try positions and moves"). It is a warning, not a hard defect, and it is the same
warning the kit's own reference patch leaves.
