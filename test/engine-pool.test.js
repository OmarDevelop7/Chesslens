'use strict';
// Exercises the real Stockfish binary: the point of the fix is process behaviour, which a mock
// cannot show. Skipped when the engine is not in the tree (CI checks out without it).
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { EnginePool } = require('../server.js');

const EXE = path.join(__dirname, '..', 'engine', process.platform === 'win32' ? 'stockfish.exe' : 'stockfish');
const have = fs.existsSync(EXE);
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const children = () => {
  try { return execSync('ps -o comm= --ppid ' + process.pid, { encoding: 'utf8' }).split('\n').filter(l => /stockfish/i.test(l)).length; }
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
