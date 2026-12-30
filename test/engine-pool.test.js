'use strict';
// Exercises the real Stockfish binary: the point of the fix is process behaviour, which a mock
// cannot show. Skipped when the engine is not in the tree (CI checks out without it).
const test = require('node:test'),
  assert = require('node:assert');
const { execSync } = require('child_process');
const { EnginePool, enginePlan } = require('../src/server/index.js');

const { EXE, have } = require('./engine-bin.js');
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const children = () => {
  try {
    return execSync('ps -o comm= --ppid ' + process.pid, { encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL' })
      .split('\n')
      .filter(l => /stockfish/i.test(l)).length;
  } catch (e) {
    return -1;
  }
};

// What the pool asks the machine for. Two processes on four cores used to ask for one thread
// each, so half of a four-core machine and half of an eight-core one sat idle for the whole
// analysis; the Light switch is the opposite end of the same plan.
test('the plan uses every core from four up, and Light is one thread and 128MB', () => {
  const os = require('os');
  const cpus = os.cpus,
    totalmem = os.totalmem;
  const box = (cores, gb) => {
    os.cpus = () => new Array(cores).fill({});
    os.totalmem = () => gb * 1024 ** 3;
  };
  try {
    box(2, 4);
    let p = enginePlan();
    assert.deepEqual([p.procs, p.threads], [1, 1], 'two cores keep one thread for the app');

    box(4, 8);
    p = enginePlan();
    assert.deepEqual([p.procs, p.threads], [2, 2], 'four cores, two processes, two threads each');
    assert.equal(p.procs * p.threads, 4, 'every core is used');
    assert.equal(p.hash, 256, 'a tenth of 8GB, split across two processes');

    box(8, 16);
    p = enginePlan();
    assert.deepEqual([p.procs, p.threads], [4, 2]);
    assert.equal(p.procs * p.threads, 8, 'every core is used');
    assert.equal(p.hash, 256, 'never more than 1GB in total');

    box(16, 32);
    p = enginePlan();
    assert.deepEqual([p.procs, p.threads], [4, 4]);
    assert.equal(p.procs * p.threads, 16, 'every core is used');

    box(8, 16);
    const light = enginePlan(true);
    assert.deepEqual([light.procs, light.threads, light.hash], [1, 1, 128], 'the smallest footprint there is');
    assert.equal(light.light, true);
    assert.equal(enginePlan(false).light, false);
    // F08: the three profiles, and what an unknown one falls back to.
    const eco = enginePlan(false, 'eco');
    assert.deepEqual([eco.procs, eco.threads, eco.hash], [1, 1, 64], 'eco is one process, one thread, 64MB');
    assert.equal(eco.light, true, 'eco is the Light plan under a newer name');
    // Max spends the same total as balanced and spends it on the whole machine: the budget is the
    // pool's, not each process's, and the threads are the cores spread over the processes. The old
    // assertion pinned procs=3 and threads=7 per process, which was 2.4GB of hash tables and 21
    // threads on an eight-core machine.
    const max = enginePlan(false, 'max');
    const bal = enginePlan(false, 'balanced');
    assert.equal(max.profile, 'max');
    assert.equal(max.procs * max.hash, bal.procs * bal.hash, 'the same total hash as the automatic plan');
    assert.ok(max.procs * max.hash <= 1024, 'and never past the 1GB ceiling');
    assert.ok(max.procs * max.threads <= 8, 'no more threads than the machine has cores');
    assert.equal(max.procs, 4, 'it still fills the pool');
    assert.equal(max.threads, 2, 'with the cores spread across the processes, not repeated in each');
    // A four-core machine: three processes, a thread each, one core left to the app.
    box(4, 8);
    const max4 = enginePlan(false, 'max');
    assert.equal(max4.procs, 3);
    assert.equal(max4.threads, 1);
    assert.ok(max4.procs * max4.hash <= 1024, 'still inside the ceiling on a small machine');
    assert.ok(max4.procs * max4.threads <= 4, 'and never more threads than cores');
    box(8, 16);
    assert.equal(enginePlan(false, 'balanced').profile, 'balanced', 'balanced is the automatic plan');
    assert.equal(enginePlan(false, 'nonsense').profile, 'balanced', 'an unknown profile is not a failed boot');
    assert.equal(enginePlan(true, 'max').profile, 'max', 'a stored profile wins over the Light switch');
  } finally {
    os.cpus = cpus;
    os.totalmem = totalmem;
  }
});

// The level that goes with that plan. It is the store's rule, not the pool's, but it is the other
// half of "what the machine gets out of the box", and it costs nothing to check here.
test('the out-of-the-box level is Strong on four cores and Balanced below it', async () => {
  const { levelFor } = await import('../app/js/state/store.js');
  assert.equal(levelFor(true, 8, false, 1), 2, 'eight cores, nothing chosen: Strong');
  assert.equal(levelFor(true, 4, false, 1), 2, 'four cores, nothing chosen: Strong');
  assert.equal(levelFor(true, 2, false, 1), 1, 'two cores: Balanced');
  assert.equal(levelFor(false, 8, false, 1), 1, 'the in-page engine: Balanced');
  assert.equal(levelFor(true, 8, true, 0), 0, 'a level the user chose is never overridden');
  assert.equal(levelFor(true, 2, true, 3), 3, 'not even when the machine disagrees with it');
});

test('a Light pool is built with one engine, one thread and 128MB', { skip: have ? false : 'no engine binary in the tree' }, () => {
  const pool = new EnginePool(EXE, { light: true });
  assert.deepEqual([pool.size, pool.threads, pool.hash], [1, 1, 128]);
  assert.equal(pool.setLight(false), true, 'switching back re-plans');
  assert.ok(pool.size >= 1 && pool.threads >= 1);
  assert.equal(pool.setLight(false), false, 'the same value changes nothing');
});

test('an idle restart starts one pool, not one per concurrent request', { skip: have ? false : 'no engine binary in the tree' }, async () => {
  const pool = new EnginePool(EXE);
  await pool.ensure();
  assert.equal(pool.engines.length, pool.size, 'pool started');
  pool.close(); // what the idle timer does
  assert.equal(pool.engines.length, 0, 'pool closed');

  const out = await Promise.all(Array.from({ length: 4 }, () => pool.analyze(FEN, 8, 200)));
  assert.equal(out.length, 4, 'every request answered');
  assert.ok(
    out.every(r => Array.isArray(r) && r[0] && typeof r[0].cp === 'number'),
    'each answer carries a score'
  );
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
  await new Promise(r => setTimeout(r, 400)); // let 'exit' land on every one of them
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
  assert.ok(
    pool.engines.some(e => e.pending > 0),
    'the search started'
  );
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
