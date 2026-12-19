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

const FAKE =
  '#!/bin/sh\n' +
  'while read line; do\n' +
  '  case "$line" in\n' +
  '    uci) echo "id name Quiet Engine"; echo "uciok" ;;\n' +
  '    isready) echo "readyok" ;;\n' +
  '    go*) : ;;\n' +
  '    quit) exit 0 ;;\n' +
  '  esac\n' +
  'done\n';

function fakeEngine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-quiet-'));
  const exe = path.join(dir, 'quiet');
  fs.writeFileSync(exe, FAKE, { mode: 0o755 });
  return exe;
}

const load = () => {
  delete require.cache[require.resolve('../src/server/engine/uci.js')];
  return require('../src/server/engine/uci.js').Engine;
};

test('a search that never answers is stopped, not left running for ever', async () => {
  process.env.CL_SEARCH_WATCHDOG_MS = '150';
  const Engine = load();
  const e = new Engine(fakeEngine(), 1, 16);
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

test('a search with a movetime is left to the engine, which has its own deadline', async () => {
  process.env.CL_SEARCH_WATCHDOG_MS = '150';
  const Engine = load();
  const e = new Engine(fakeEngine(), 1, 16);
  try {
    await e.init();
    const p = e.analyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 30, 50);
    const outcome = await Promise.race([
      p.then(
        () => 'answered',
        err => (err && err.code) || 'error'
      ),
      new Promise(r => setTimeout(() => r('still-running'), 400))
    ]);
    assert.equal(outcome, 'still-running', 'the watchdog did not fire on a timed search');
  } finally {
    e.close();
    delete process.env.CL_SEARCH_WATCHDOG_MS;
  }
});
