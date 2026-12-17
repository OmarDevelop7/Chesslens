'use strict';
// A slow engine boot must not hold the rest of the app hostage.
//
// The server boots Stockfish in the background on purpose: a 100 MB binary can take seconds on a
// cold start, and the window must paint anyway. That promise is what this file tests, because it
// is invisible in the code - it depends on nothing awaiting the boot except /api/info.
//
// The engine here is a stub that sleeps before it answers `uci`, so the boot really is slow
// without needing a real binary in the tree.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { start } = require('../src/server/index.js');

const ROOT = path.join(__dirname, '..', 'app');
const SLOW_MS = 2000;

// A stockfish-shaped stub: silent until asked, slow to answer `uci`, then it behaves.
function slowEngine() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cl-slow-')), 'slow-engine');
  fs.writeFileSync(file, `#!/usr/bin/env node
const readline = require('readline');
const sleep = ms => new Promise(r => setTimeout(r, ms));
readline.createInterface({ input: process.stdin }).on('line', async line => {
  if (line === 'uci') { await sleep(${SLOW_MS}); process.stdout.write('id name Slowfish\\nuciok\\n'); }
  else if (line === 'isready') process.stdout.write('readyok\\n');
  else if (line === 'quit') process.exit(0);
  else if (line.startsWith('go')) process.stdout.write('bestmove e2e4\\n');
});
`);
  fs.chmodSync(file, 0o755);
  return file;
}

// Every upstream call the import makes answers 404, so the import finishes by itself.
const notFoundFetch = async url => ({
  ok: false, status: 404, url: String(url),
  headers: { get: () => null },
  text: async () => '{}', json: async () => ({}),
});

const ms = async fn => { const t = Date.now(); const v = await fn(); return { v, ms: Date.now() - t }; };

test('the store, the page and an import answer while the engine is still booting', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-slow-data-'));
  const srv = await start({ root: ROOT, engine: slowEngine(), dataDir, fetch: notFoundFetch });
  const base = `http://127.0.0.1:${srv.port}`;
  const call = (p, opt = {}) => fetch(base + p, { ...opt, headers: { 'x-cl-token': srv.token, 'content-type': 'application/json', ...(opt.headers || {}) } });
  try {
    // The boot has just started. Nothing below may wait for it.
    const booting = await Promise.race([
      srv.engineReady.then(() => 'finished'),
      new Promise(r => setTimeout(() => r('still booting'), 100)),
    ]);
    assert.equal(booting, 'still booting', 'the engine is genuinely still starting for this test to mean anything');

    const store = await ms(() => call('/api/store'));
    assert.equal(store.v.status, 200, 'the store answers');
    assert.ok(store.ms < 1000, 'the store did not wait for the engine: ' + store.ms + ' ms');

    const page = await ms(() => fetch(base + '/'));
    assert.equal(page.v.status, 200, 'the page is served');
    assert.ok(page.ms < 1000, 'the page did not wait for the engine: ' + page.ms + ' ms');

    const imp = await ms(() => call('/api/import?site=c&user=tester&page=1'));
    assert.ok(imp.v.status < 500, 'the import answered with a real status: ' + imp.v.status);
    assert.ok(imp.ms < 1500, 'the import did not wait for the engine: ' + imp.ms + ' ms');

    // /api/info is the one route that does wait, and it must then report a working engine.
    const info = await ms(() => call('/api/info'));
    assert.equal(info.v.status, 200, 'the engine is up by the time info answers');
    const body = await info.v.json();
    assert.equal(body.name, 'Slowfish', 'it is the engine we started');
    assert.ok(info.ms >= SLOW_MS - 200, 'info really waited for the boot: ' + info.ms + ' ms');
  } finally { srv.close(); }
});

test('a second request while the engine boots does not start a second boot', async () => {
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
  } finally { srv.close(); }
});
