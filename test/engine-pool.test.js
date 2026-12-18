'use strict';
// Exercises the real Stockfish binary: the point of the fix is process behaviour, which a mock
// cannot show. Skipped when the engine is not in the tree (CI checks out without it).
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { EnginePool } = require('../src/server/index.js');

const EXE = path.join(__dirname, '..', 'engine', process.platform === 'win32' ? 'stockfish.exe' : 'stockfish');
const have = fs.existsSync(EXE);
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const children = () => {
  try { return execSync('ps -o comm= --ppid ' + process.pid, { encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL' }).split('\n').filter(l => /stockfish/i.test(l)).length; }
  catch (e) { return -1; }
};

test('an idle restart starts one pool, not one per concurrent request', { skip: have ? false : 'no engine binary in the tree' }, async () => {
  const pool = new EnginePool(EXE);
  await pool.ensure();
  assert.equal(pool.engines.length, pool.size, 'pool started');
  pool.close();                                  // what the idle timer does
  assert.equal(pool.engines.length, 0, 'pool closed');

  const out = await Promise.all(Array.from({ length: 4 }, () => pool.analyze(FEN, 8, 200)));
  assert.equal(out.length, 4, 'every request answered');
  assert.ok(out.every(r => Array.isArray(r) && r[0] && typeof r[0].cp === 'number'), 'each answer carries a score');
  assert.equal(pool.engines.length, pool.size, 'one pool after four concurrent starts');

  const n = children();
  if (n >= 0) assert.ok(n <= pool.size, 'engine processes alive: ' + n + ', expected at most ' + pool.size);
  pool.close();
});

// A dead engine used to stay in the pool and keep taking work, so every analysis failed until
// the idle timer restarted the pool. Killing it here is the OOM-kill-on-a-small-laptop case.
test('an engine that dies is replaced, not left taking work', { skip: have ? false : 'no engine binary in the tree' }, async () => {
  const pool = new EnginePool(EXE);
  await pool.ensure();
  pool.engines.forEach(e => e.proc.kill('SIGKILL'));
  await new Promise(r => setTimeout(r, 400));          // let 'exit' land on every one of them
  const out = await pool.analyze(FEN, 8, 200);
  assert.ok(out[0] && typeof out[0].cp === 'number', 'the search still answers: ' + JSON.stringify(out));
  assert.ok(pool.engines.length && pool.engines.every(e => !e.dead), 'and no dead engine is left in the pool');
  pool.close();
});

test('a search whose engine dies mid-flight is retried once, and a cancel is not', { skip: have ? false : 'no engine binary in the tree' }, async () => {
  const pool = new EnginePool(EXE);
  await pool.ensure();
  const long = pool.analyze(FEN, 30, 4000);
  // Kill only once the search has actually been handed to an engine: a fixed delay raced the
  // start of the search, and on a slower runner the kill landed before it.
  for (let i = 0; i < 200 && !pool.engines.some(e => e.pending > 0); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(pool.engines.some(e => e.pending > 0), 'the search started');
  pool.engines.forEach(e => e.proc.kill('SIGKILL'));
  const out = await long;
  assert.ok(out[0] && typeof out[0].cp === 'number', 'the retry answered: ' + JSON.stringify(out));

  // A cancel is the user's doing, so it must come back as a cancel at once, not as a retry.
  const t0 = Date.now();
  const cancel = pool.analyze(FEN, 30, 4000);
  const expectCancel = assert.rejects(cancel, e => e.code === 'aborted', 'a cancelled search is reported as cancelled');
  for (let i = 0; i < 200 && !pool.engines.some(e => e.pending > 0); i++) await new Promise(r => setTimeout(r, 10));
  await pool.stop();
  await expectCancel;
  assert.ok(Date.now() - t0 < 3000, 'and it did not sit through a retry');
  pool.close();
});

// The runners have several cores, so the pool has more than one process there and a kill takes
// them all at once. One core here would never show that, so the size is forced.
test('a kill that takes a pool of three is survived', { skip: have ? false : 'no engine binary in the tree' }, async () => {
  const pool = new EnginePool(EXE);
  pool.size = 3;
  await pool.ensure();
  assert.equal(pool.engines.length, 3, 'three engines');
  pool.engines.forEach(e => e.proc.kill('SIGKILL'));
  const out = await pool.analyze(FEN, 8, 200);
  assert.ok(out[0] && typeof out[0].cp === 'number', 'the search answered: ' + JSON.stringify(out));
  pool.close();
});
