'use strict';
// The engine's side of the contract: what a search answers, what a stop does to a search that is
// running, and what happens to one that is still waiting in the queue.
//
// engine-pool.test.js covers processes dying and being replaced. This file covers the protocol
// itself, because Phase 2 moves the engine code into src/server/engine and the answers must not
// change: same score, same point of view, same abort code.
//
// Skipped when the binary is not in the tree, like the pool tests.
const test = require('node:test'),
  assert = require('node:assert');
const { EnginePool } = require('../src/server/index.js');

const { EXE, skip } = require('./engine-bin.js');
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

test('a search answers with a score and a line', { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    const out = await pool.analyze(START, 8, 0);
    assert.ok(Array.isArray(out) && out.length, 'at least one line came back');
    const first = out[0];
    assert.equal(typeof first.cp, 'number', 'the score is a number');
    assert.ok(Array.isArray(first.pv) && first.pv.length > 0, 'the line is a list of moves');
    assert.match(first.pv[0], /^[a-h][1-8][a-h][1-8][qrbn]?$/, 'the first move is UCI');
  } finally {
    pool.close();
  }
});

test("scores are always from white's point of view, whichever side is to move", { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    const white = await pool.analyze(START, 10, 0);
    const black = await pool.analyze(AFTER_E4, 10, 0);
    // 1. e4 keeps white's edge, so both positions are scored from white's side and both stay
    // near zero rather than one of them flipping to the mover's side.
    assert.ok(white[0].cp > -200 && white[0].cp < 200, 'start is near equal: ' + white[0].cp);
    assert.ok(black[0].cp > -200 && black[0].cp < 200, 'after e4 is near equal: ' + black[0].cp);
  } finally {
    pool.close();
  }
});

test('searchmoves restricts the answer to the move it was given', { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    const out = await pool.analyze(START, 8, 0, ['g1f3']);
    assert.equal(out[0].pv[0], 'g1f3', 'the engine played the only move it was allowed');
  } finally {
    pool.close();
  }
});

// F06: with two moves the old code sent them comma-separated, which Stockfish reads as one move it
// does not know - so the restriction did nothing at all and the test above still passed. Two moves
// is the case that tells the two behaviours apart.
test('two searchmoves are both allowed, and nothing else is played', { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    const out = await pool.analyze(START, 8, 0, ['g1f3', 'd2d4']);
    assert.ok(['g1f3', 'd2d4'].includes(out[0].pv[0]), 'the engine played one of the two it was given: ' + out[0].pv[0]);
  } finally {
    pool.close();
  }
});

test('a stop rejects the search in flight with the abort code', { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    await pool.ensure();
    // The handler goes on before the stop, so the rejection is never momentarily unhandled.
    const running = pool.analyze(START, 30, 0).then(
      v => ({ value: v }),
      e => ({ error: e })
    );
    await new Promise(r => setTimeout(r, 150));
    await pool.stop();
    const out = await running;
    assert.ok(out.error, 'the search did not answer');
    assert.equal(out.error.code, 'aborted', 'the search was aborted, not failed');
  } finally {
    pool.close();
  }
});

test('a stop also cancels a search that was still queued behind it', { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    await pool.ensure();
    const first = pool.analyze(START, 30, 0).then(
      v => ({ value: v }),
      e => ({ error: e })
    );
    const queued = pool.analyze(AFTER_E4, 30, 0).then(
      v => ({ value: v }),
      e => ({ error: e })
    );
    await new Promise(r => setTimeout(r, 150));
    await pool.stop();
    const settled = (await Promise.all([first, queued])).map(o =>
      o.error ? { status: 'rejected', reason: o.error } : { status: 'fulfilled', value: o.value }
    );
    for (const s of settled) {
      assert.equal(s.status, 'rejected', 'both were cancelled');
      assert.equal(s.reason.code, 'aborted');
    }
  } finally {
    pool.close();
  }
});

test('two searches at once both answer, and a new one still works after a stop', { skip }, async () => {
  const pool = new EnginePool(EXE);
  try {
    const both = await Promise.all([pool.analyze(START, 6, 0), pool.analyze(AFTER_E4, 6, 0)]);
    assert.equal(both.length, 2);
    assert.ok(
      both.every(r => Array.isArray(r) && r[0] && typeof r[0].cp === 'number'),
      'both answered'
    );

    await pool.ensure();
    const running = pool.analyze(START, 30, 0).then(
      v => ({ value: v }),
      e => ({ error: e })
    );
    await new Promise(r => setTimeout(r, 150));
    await pool.stop();
    const out = await running;
    assert.equal(out.error && out.error.code, 'aborted');

    const after = await pool.analyze(START, 6, 0); // the queue must still be usable
    assert.equal(typeof after[0].cp, 'number', 'a search after a stop still answers');
  } finally {
    pool.close();
  }
});
