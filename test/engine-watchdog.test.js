// @ts-nocheck - the fake engine is a shell script, and the checker reads a promise rejection as
// unknown; the shapes are the point of the test.
'use strict';
// F08: a search with no movetime has no end but its own depth. Before this, a slow position could
// run until the app was closed - and the idle timer, which treats engine output as activity, would
// never close it either. A fake engine that answers the handshake and then goes quiet is the only
// way to test that without waiting a real minute for a real search.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');

// A node script, not a shell script: Windows cannot execute one, and a stub that only starts on
// POSIX turns a product test into a test of the runner. The engine spawns node with this file, so
// the protocol, the queue and the watchdog under test are the same code on all three platforms.
const FAKE = [
  "let buf = '';",
  "const out = s => process.stdout.write(s + '\\n');",
  "process.stdin.on('data', d => {",
  "  buf += d;",
  "  let i;",
  "  while ((i = buf.indexOf('\\n')) >= 0) {",
  "    const line = buf.slice(0, i); buf = buf.slice(i + 1);",
  "    if (line === 'uci') { out('id name Quiet Engine'); out('uciok'); }",
  "    else if (line === 'isready') out('readyok');",
  "    else if (line.indexOf('go') === 0) { /* a search that never answers */ }",
  "    else if (line === 'quit') process.exit(0);",
  "  }",
  "});",
  "process.stdin.on('end', () => process.exit(0));"
].join('\n');

function fakeEngine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-quiet-'));
  const script = path.join(dir, 'quiet.js');
  fs.writeFileSync(script, FAKE);
  return script;
}

// The seam the Engine already has for exactly this (F16): the program it runs is node, and the
// argument is the stub. Nothing else about the spawn changes.
const spawnNode = (exe, args, opts) => require('child_process').spawn(process.execPath, [exe], opts);

const load = () => {
  delete require.cache[require.resolve('../src/server/engine/uci.js')];
  return require('../src/server/engine/uci.js').Engine;
};

test('a search that never answers is stopped, not left running for ever', async () => {
  process.env.CL_SEARCH_WATCHDOG_MS = '150';
  const Engine = load();
  const e = new Engine(fakeEngine(), 1, 16, spawnNode);
  try {
    await e.init();
    const started = Date.now();
    await assert.rejects(
      () => e.analyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 30, 0),
      err => err.code === 'timeout',
      'the caller is told it timed out rather than waiting for ever'
    );
    assert.ok(Date.now() - started < 5000, 'and it did not wait for the engine to change its mind');
  } finally {
    e.close();
    delete process.env.CL_SEARCH_WATCHDOG_MS;
  }
});

test('a timed search that never answers is stopped too, once its own deadline has passed', async () => {
  // A movetime search was left to the engine, which stops itself at the deadline - unless it does
  // not: a stopped, wedged or killed process sends no bestmove, and the queue waited for ever. The
  // watchdog now covers it, at its own budget plus the grace the reply is given.
  process.env.CL_SEARCH_WATCHDOG_MS = '60000';
  process.env.CL_SEARCH_GRACE_MS = '150';
  const Engine = load();
  const e = new Engine(fakeEngine(), 1, 16, spawnNode);
  try {
    await e.init();
    const started = Date.now();
    await assert.rejects(
      () => e.analyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 30, 50),
      err => err.code === 'timeout',
      'a timed search that never answers is told it timed out'
    );
    const took = Date.now() - started;
    assert.ok(took < 5000, 'and it did not wait for the engine to change its mind');
    assert.ok(took >= 150, 'it waited for the grace on top of the movetime, not for nothing: ' + took + 'ms');
  } finally {
    e.close();
    delete process.env.CL_SEARCH_WATCHDOG_MS;
    delete process.env.CL_SEARCH_GRACE_MS;
  }
});
