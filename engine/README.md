# engine/

The Stockfish binary the app analyses with lives here at runtime. Nothing in this folder is
committed: `.gitignore` ignores everything except this file.

## What goes here

| Platform | File | Source |
| --- | --- | --- |
| Windows | `stockfish.exe` | [official-stockfish/Stockfish, `sf_19`, `stockfish-windows-x86-64-universal.zip`](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19) |
| Linux | `stockfish` | same release, `stockfish-linux-x86-64-universal.tar.gz` |
| macOS | `stockfish` | same release, `stockfish-macos-universal.tar.gz` |

Stockfish is GPL-3.0. The licence text ships in `LICENSE` at the root of this repository, and
the build workflow downloads the binary from the official release rather than committing it.

## Who puts it there

- **The packaged app:** `.github/workflows/build.yml` downloads the release asset for each
  platform, copies the binary in here, runs it once with `uci` to prove it starts, and then
  packages. `electron-builder` copies this folder into the app as an extra resource.
- **Running from source:** download the binary for your platform and put it here yourself.

## Why the build checks it

`scripts/check-engine.js` runs before packaging and stops the build when the binary for the
target platform is missing, instead of shipping an installer that silently falls back to the
slower engine that runs inside the page. If you see its message, the download step did not
run or did not put the file where it expected.
