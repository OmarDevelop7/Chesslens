'use strict';
// F06/F16: what the engine is actually told. The real binary is not in every checkout, and even
// where it is, a test that drives it can only see the answer, not the question. This one hands the
// engine a fake child process, so the `go` line it writes is readable - which is where the bug was:
// two searchmoves went out comma-separated, one unknown move to Stockfish, and the restriction
// silently did nothing.
// The deadline every wait in uci.js uses, shortened here: these tests drive a fake child that
// answers in the same tick, so the production 30s budget would only make the suite slow. The
// stop test below needs the deadline short enough to watch it expire.
process.env.CL_INIT_TIMEOUT_MS = '3000';
const test = require('node:test'),
  assert = require('node:assert');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { Engine } = require('../src/server/engine/uci.js');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** A child process that records what is written to it and answers like Stockfish would. */
function fakeChild() {
  const proc = /** @type {any} */ (new EventEmitter());
  const written = [];
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.stdin = new PassThrough();
  proc.stdin.on('data', d => {
    for (const line of d.toString().split('\n').filter(Boolean)) written.push(line);
  });
  proc.stdin.on('error', () => {});
  proc.kill = () => proc.emit('exit', 0);
  proc.pid = 4242;
  return { proc, written };
}

/** Answer a search the way Stockfish does: one info line with a pv, then bestmove. */
const answer = (proc, move = 'e2e4') => {
  setImmediate(() => {
    proc.stdout.write('info depth 18 multipv 1 score cp 31 pv ' + move + ' e7e5\n');
    proc.stdout.write('bestmove ' + move + '\n');
  });
};

test('analyze writes the go line UCI reads, for no move, one move and two', async () => {
  const cases = [
    { moves: undefined, want: 'go depth 18' },
    { moves: [], want: 'go depth 18' },
    { moves: ['e2e4'], want: 'go depth 18 searchmoves e2e4' },
    { moves: ['e2e4', 'd2d4'], want: 'go depth 18 searchmoves e2e4 d2d4' },
    { moves: 'e2e4 d2d4', want: 'go depth 18 searchmoves e2e4 d2d4' }
  ];
  for (const c of cases) {
    const { proc, written } = fakeChild();
    const engine = new Engine('ignored', 1, 16, /** @type {any} */ (() => proc));
    answer(proc);
    const out = await engine.analyze(START, 18, 0, c.moves);
    const go = written.find(l => l.startsWith('go '));
    assert.equal(go, c.want, 'the line for ' + JSON.stringify(c.moves));
    assert.ok(Array.isArray(out) && out.length, 'and the answer still comes back');
    engine.proc.kill();
  }
});

test('a search that asks for two moves restricts the answer to them, not to neither', async () => {
  const { proc, written } = fakeChild();
  const engine = new Engine('ignored', 1, 16, /** @type {any} */ (() => proc));
  answer(proc, 'd2d4');
  const out = await engine.analyze(START, 18, 0, ['e2e4', 'd2d4']);
  const go = written.find(l => l.startsWith('go '));
  assert.ok(!go.includes(','), 'no comma survives into the line: ' + go);
  assert.equal(go.split('searchmoves ')[1].split(' ').length, 2, 'two moves, space separated');
  assert.equal(out[0].pv[0], 'd2d4', 'the engine played the move it was restricted to');
  engine.proc.kill();
});

test('the position line goes out before the search line', async () => {
  const { proc, written } = fakeChild();
  const engine = new Engine('ignored', 1, 16, /** @type {any} */ (() => proc));
  answer(proc);
  await engine.analyze(START, 12, 0);
  assert.deepEqual(
    written.filter(l => l.startsWith('position ') || l.startsWith('go ')).map(l => l.split(' ')[0]),
    ['position', 'go'],
    'UCI needs the position first'
  );
  engine.proc.kill();
});

test('a stop that is never answered kills the engine instead of waiting for ever', async () => {
  // A live but silent engine answers "stop" with nothing. The barrier used to wait for readyok with
  // no deadline at all, so the queue - and the Cancel button awaiting it - hung on a process that
  // was never going to answer. Raced against a timer so the old code fails here instead of hanging
  // the suite.
  const { proc, written } = fakeChild();
  const engine = new Engine('ignored', 1, 16, /** @type {any} */ (() => proc));
  let killed = false;
  const realKill = proc.kill;
  proc.kill = () => {
    killed = true;
    realKill();
  };
  const t0 = Date.now();
  let timer;
  const gaveUp = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error('stop() never returned: the barrier has no deadline')), 8000);
  });
  try {
    await Promise.race([engine.stop(), gaveUp]);
  } finally {
    clearTimeout(timer);
  }
  assert.ok(written.includes('isready'), 'the barrier was asked for');
  assert.ok(Date.now() - t0 < 8000, 'and the wait ended rather than hanging');
  assert.equal(engine.dead, true, 'the engine is marked dead so the pool replaces it');
  assert.equal(killed, true, 'and the process was killed');
});
