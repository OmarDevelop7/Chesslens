# Contributing

ChessLens is a desktop app: an Electron shell around a local web app, with the analysis done by
Stockfish over UCI. There are no runtime dependencies, and that is a rule rather than an accident -
`npm ls --omit=dev` is empty and CI fails if that changes.

## Getting it running

```bash
git clone https://github.com/OmarDevelop7/Chesslens.git
cd Chesslens
npm install
npm start            # the desktop app
npm run serve        # the same server, in a browser, for debugging
```

The engine is not in the repository. Put a Stockfish binary at `engine/stockfish` (macOS/Linux) or
`engine/stockfish.exe` (Windows), or run `npm run check-engine`, which fetches the pinned build and
verifies its sha256. Without it the app still runs on the bundled WebAssembly engine, and eleven
engine tests skip.

## The gates

All of them run in CI and all of them fail when their number goes up. They are ratchets, not targets:
when you fix something, lower the baseline in the same commit.

| Command | What it holds |
| --- | --- |
| `npm test` | the suite; `CL_REQUIRE_ENGINE=1` turns a skipped engine test into a failure |
| `npm run lint:gate` | `lint-baseline.json`, the number of warnings open |
| `npm run typecheck:gate` | `typecheck-baseline.json`, the number of diagnostics open |
| `npm run coverage:gate` | `coverage-baseline.json`, the line coverage floor |
| `node scripts/format-gate.js` | Prettier over the files the branch changes |

Anything that touches the page has an acceptance the unit tests cannot give you: the screen has to
look the same afterwards.

```bash
npx electron-builder --linux dir --publish never
node scripts/screenshot-sweep.js --out /tmp/before
# make the change, rebuild, then
node scripts/screenshot-sweep.js --out /tmp/after
python3 scripts/screenshot-diff.py /tmp/before /tmp/after
```

The sweep photographs every screen at four widths in both languages - 64 images, including the game
view on its summary, moves and mistakes tabs - against a library it seeds itself, so the screens have
content on them. Two runs of the same build must be identical before it is evidence of anything.

## Commits

Conventional Commits, one finding per commit, and the body says what changed and how it was checked.
If a test has to change because a contract genuinely changed, say why in the commit; never weaken an
assertion to make a run go green.

## Reporting a bug

Include the version from Settings, the platform, and what you did. If it is a security issue, see
SECURITY.md instead of opening an issue.
