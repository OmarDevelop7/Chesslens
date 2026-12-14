// electron-builder copies engine/ into the installer. On a fresh clone engine/ is empty: the
// binaries are never committed, the release workflow downloads them. A build there used to
// produce an installer with no engine and no error, so every machine that installed it fell
// back to the slower in-page engine. Fail here instead, before electron-builder starts.
'use strict';
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'engine');
const need = process.platform === 'win32' ? ['stockfish.exe'] : ['stockfish'];
const missing = need.filter(f => {
  const p = path.join(dir, f);
  try { return !fs.statSync(p).isFile() || fs.statSync(p).size < 1024 * 1024; } catch (e) { return true; }
});
if (missing.length) {
  console.error('\nChessLens build stopped: the engine is missing.');
  console.error('  engine/ has no usable ' + missing.join(', ') + '.');
  console.error('  An installer built without it can only run the slower in-page engine.');
  console.error('  Get the binaries first (see engine/README.md), then run the build again.\n');
  process.exit(1);
}
console.log('engine ok: ' + need.map(f => path.join('engine', f)).join(', '));
