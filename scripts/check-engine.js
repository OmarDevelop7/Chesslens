// The Stockfish binary this app ships: fetched if it is not here, and checked against a pinned
// sha256 either way.
//
// electron-builder copies engine/ into the installer. On a fresh clone engine/ is empty: the
// binaries are never committed. A build there used to produce an installer with no engine and no
// error, so every machine that installed it fell back to the slower in-page engine.
//
//   node scripts/check-engine.js             fetch it when it is missing, then verify it
//   node scripts/check-engine.js --no-fetch  verify only; what `npm run dist` runs, so packaging
//                                            never waits on the network
//
// A binary that is present but is not the pinned build is refused, never replaced: it is the file
// the installer would carry, and silently swapping it would hide whatever put it there.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const RELEASE = 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19';

// The archive and the binary inside it, each pinned. The Linux binary is the build
// .github/workflows/ci.yml has always pinned; the Windows and macOS entries were taken from the
// same sf_19 release on 2026-12-18, so a swapped or re-uploaded asset is caught here instead of
// being packaged into an installer. .github/workflows/build.yml pins the same archives, and a test
// (test/package.test.js) fails if the two files ever disagree.
const BUILDS = {
  'linux-x64': { asset: 'stockfish-linux-x86-64-universal.tar.gz', assetSha: '9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f', bin: 'stockfish', binSha: '0f83d24cc46d2c66c60f16001af5444873bc112b7d028594513426894c12da19' },
  'win32-x64': { asset: 'stockfish-windows-x86-64-universal.zip', assetSha: '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7', bin: 'stockfish.exe', binSha: '45bc8e4969147db9c2eb533810637994619bff0eacc81ccfd9854394901bcbd0' },
  'darwin-x64': { asset: 'stockfish-macos-universal.tar.gz', assetSha: 'a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77', bin: 'stockfish', binSha: '8eed61129d1493c5d1f2fd9323f0c54c47ac49319911fbde18c6b9c87e8b13c5' },
};
BUILDS['darwin-arm64'] = BUILDS['darwin-x64'];   // one universal binary, so one set of hashes

const ENGINE_DIR = path.join(__dirname, '..', 'engine');
const NOISE = /\.(md|txt|cff)$/i;
const MIN_BINARY = 1048576;      // anything smaller is a source file or a readme, not the engine
const EXECUTABLE = 0o755;
const CHUNK = 1048576;           // the hashing buffer

function sha256(file) {
  const h = crypto.createHash('sha256'), buf = Buffer.allocUnsafe(CHUNK), fd = fs.openSync(file, 'r');
  try { let n; while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); }
  finally { fs.closeSync(fd); }
  return h.digest('hex');
}

async function download(url, dest) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error('the download failed: HTTP ' + r.status);
  await pipeline(Readable.fromWeb(/** @type {any} */ (r.body)), fs.createWriteStream(dest));
}

// The release ships the binary inside a folder with its sources; the one file worth keeping is the
// executable, and it is the only one of them that is bigger than a megabyte.
function findBinary(dir, build) {
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { const hit = walk(p); if (hit) return hit; continue; }
      if (e.name.startsWith('stockfish') && !NOISE.test(e.name) && fs.statSync(p).size > MIN_BINARY) return p;
    }
    return null;
  };
  return walk(dir);
}

function unpack(archive, dir, build) {
  fs.mkdirSync(dir, { recursive: true });
  if (build.asset.endsWith('.zip')) {
    // Windows ships no unzip, and this has to work on the machine the app is built on.
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${dir}' -Force`], { stdio: 'inherit' });
  } else {
    execFileSync('tar', ['xzf', archive, '-C', dir], { stdio: 'inherit' });
  }
}

async function fetchBuild(build, target) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chesslens-engine-'));
  try {
    const archive = path.join(tmp, build.asset);
    console.log('downloading ' + build.asset + ' ...');
    await download(RELEASE + '/' + build.asset, archive);
    const got = sha256(archive);
    if (got !== build.assetSha) throw new Error('the downloaded archive is not the build this repository expects\n  expected ' + build.assetSha + '\n  got      ' + got);
    const out = path.join(tmp, 'x');
    unpack(archive, out, build);
    const bin = findBinary(out, build);
    if (!bin) throw new Error('no binary in ' + build.asset);
    const binSha = sha256(bin);
    if (binSha !== build.binSha) throw new Error('the binary inside ' + build.asset + ' is not the pinned one\n  expected ' + build.binSha + '\n  got      ' + binSha);
    fs.mkdirSync(ENGINE_DIR, { recursive: true });
    fs.copyFileSync(bin, target);
    fs.chmodSync(target, EXECUTABLE);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const key = process.platform + '-' + process.arch;
  const build = BUILDS[key];
  if (!build) {
    console.error('\nChessLens: no Stockfish build is pinned for ' + key + '.');
    console.error('  Pinned: ' + Object.keys(BUILDS).join(', ') + '.');
    console.error('  Put the binary in engine/ by hand, or add the build to scripts/check-engine.js.\n');
    process.exit(1);
  }
  const target = path.join(ENGINE_DIR, build.bin);
  const noFetch = process.argv.includes('--no-fetch');

  if (fs.existsSync(target)) {
    const got = sha256(target);
    if (got !== build.binSha) {
      console.error('\nChessLens build stopped: engine/' + build.bin + ' is not the Stockfish build this repository ships.');
      console.error('  expected ' + build.binSha);
      console.error('  got      ' + got);
      console.error('  Delete it and run `npm run check-engine` to fetch the right one.\n');
      process.exit(1);
    }
    console.log('engine ok: engine/' + build.bin + ' is the pinned Stockfish 19 build');
    return;
  }

  if (noFetch) {
    console.error('\nChessLens build stopped: the engine is missing.');
    console.error('  engine/ has no usable ' + build.bin + '.');
    console.error('  An installer built without it can only run the slower in-page engine.');
    console.error('  Run `npm run check-engine` to fetch and verify it, then build again.\n');
    process.exit(1);
  }

  try {
    await fetchBuild(build, target);
  } catch (e) {
    console.error('\nChessLens: could not put the engine in place.');
    console.error('  ' + String(e.message).split('\n').join('\n  ') + '\n');
    process.exit(1);
  }
  console.log('engine ok: fetched and verified engine/' + build.bin);
}

main().catch((e) => { console.error(e); process.exit(1); });
