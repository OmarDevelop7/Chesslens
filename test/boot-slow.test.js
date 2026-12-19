'use strict';
// A slow engine boot must not hold the rest of the app hostage.
//
// The server boots Stockfish in the background on purpose: a 100 MB binary can take seconds on a
// cold start, and the window must paint anyway. That promise is what this file tests, because it
// is invisible in the code - it depends on nothing awaiting the boot except /api/info.
//
// The engine here is a stub that sleeps before it answers `uci`, so the boot really is slow
// without needing a real binary in the tree.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { start } = require('../src/server/index.js');

const ROOT = path.join(__dirname, '..', 'app');
const SLOW_MS = 2000;

// A stockfish-shaped stub: silent until asked, slow to answer `uci`, then it behaves.
function slowEngine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-slow-'));
  const js = path.join(dir, 'slow-engine.js');
  fs.writeFileSync(
    js,
    `
const readline = require('readline');
const sleep = ms => new Promise(r => setTimeout(r, ms));
readline.createInterface({ input: process.stdin }).on('line', async line => {
  if (line === 'uci') { await sleep(${SLOW_MS}); process.stdout.write('id name Slowfish\\nuciok\\n'); }
  else if (line === 'isready') process.stdout.write('readyok\\n');
  else if (line === 'quit') process.exit(0);
  else if (line.startsWith('go')) process.stdout.write('bestmove e2e4\\n');
});
`
  );
  const sh = path.join(dir, 'slow-engine');
  fs.writeFileSync(sh, '#!/usr/bin/env node\n' + fs.readFileSync(js, 'utf8'));
  fs.chmodSync(sh, 0o755);
  return sh;
}

// Every upstream call the import makes answers 404, so the import finishes by itself.
const notFoundFetch = async url => ({
  ok: false,
  status: 404,
  url: String(url),
  headers: { get: () => null },
  text: async () => '{}',
  json: async () => ({})
});

const ms = async fn => {
  const t = Date.now();
  const v = await fn();
  return { v, ms: Date.now() - t };
};

// Windows cannot spawn a script stub: Node refuses a .cmd without a shell and the server spawns the
// engine binary itself, so this file's slow engine cannot exist there. The behaviour it tests is
// not left unmeasured on Windows - the packaged-app smoke in build.yml opens the built exe and
// analyses a game through a real engine boot.
const NO_STUB_ON_WINDOWS =
  process.platform === 'win32' ? 'a script stub cannot be spawned directly on Windows; the packaged-app smoke covers a real boot there' : false;

test('the store, the page and an import answer while the engine is still booting', { skip: NO_STUB_ON_WINDOWS }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-slow-data-'));
  const srv = await start({ root: ROOT, engine: slowEngine(), dataDir, fetch: notFoundFetch });
  const base = `http://127.0.0.1:${srv.port}`;
  const call = (p, opt = {}) => fetch(base + p, { ...opt, headers: { 'x-cl-token': srv.token, 'content-type': 'application/json', ...(opt.headers || {}) } });
  try {
    // The boot has just started and the pool does not exist until it finishes. That is the state
    // this file is about, and it is read directly instead of racing a timer: a slow runner and a
    // fast runner both see the same thing.
    assert.equal(srv.engine, null, 'the engine is genuinely still starting for this test to mean anything');

    const store = await ms(() => call('/api/store'));
    assert.equal(store.v.status, 200, 'the store answers');
    assert.ok(store.ms < 1000, 'the store did not wait for the engine: ' + store.ms + ' ms');

    // F03: the page needs the token too, so this presents it the way the app's session does.
    const page = await ms(() => fetch(base + '/', { headers: { 'x-cl-token': srv.token } }));
    assert.equal(page.v.status, 200, 'the page is served');
    assert.ok(page.ms < 1000, 'the page did not wait for the engine: ' + page.ms + ' ms');

    const imp = await ms(() => call('/api/import?site=c&user=tester&page=1'));
    assert.ok(imp.v.status < 500, 'the import answered with a real status: ' + imp.v.status);
    assert.ok(imp.ms < 1500, 'the import did not wait for the engine: ' + imp.ms + ' ms');

    // /api/info is the one route that does wait, and it must then report a working engine.
    assert.equal(srv.engine, null, 'and it is still not up after the store, the page and the import answered');
    const info = await ms(() => call('/api/info'));
    assert.equal(info.v.status, 200, 'the engine is up by the time info answers');
    const body = await info.v.json();
    assert.equal(body.name, 'Slowfish', 'it is the engine we started');
    // That info waited is proven by state, not by a stopwatch: the engine was not up when it was
    // asked (asserted above), and the answer names the engine that only exists once the boot
    // finished. A duration floor here measured how fast the three calls before it were - 1750ms
    // on a macOS runner against a 2000ms stub - which is not what this file is about.
    assert.ok(srv.engine, 'and the pool exists once info has answered');
  } finally {
    srv.close();
  }
});

test('a second request while the engine boots does not start a second boot', { skip: NO_STUB_ON_WINDOWS }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-slow-data2-'));
  const srv = await start({ root: ROOT, engine: slowEngine(), dataDir, fetch: notFoundFetch });
  const base = `http://127.0.0.1:${srv.port}`;
  const call = p => fetch(base + p, { headers: { 'x-cl-token': srv.token } });
  try {
    const [a, b] = await Promise.all([call('/api/info'), call('/api/info')]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal((await a.json()).name, 'Slowfish');
    assert.equal((await b.json()).name, 'Slowfish');
    assert.equal(srv.engine.size, srv.engine.engines.length, 'one pool, sized once');
  } finally {
    srv.close();
  }
});
