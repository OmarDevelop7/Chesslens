'use strict';
// The judgement maths, against values worked out from the published Lichess formulas rather than
// from this implementation: a test that only restates the code cannot catch the code being wrong.
const test = require('node:test'), assert = require('node:assert');
const A = require('../app/js/domain/judge.js');

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, a + ' != ' + b);

test('winPct follows the Lichess curve and saturates at the ends', () => {
  near(A.winPct(0), 50);
  near(A.winPct(100), 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * 100)) - 1), 1e-9);
  assert.ok(A.winPct(500) > A.winPct(100), 'bigger score, bigger chance');
  assert.ok(A.winPct(-500) < 50 && A.winPct(500) > 50, 'signed');
  near(A.winPct(1500), A.winPct(4000), 1e-9);
});

test('accPct is 100 for no drop and falls as the drop grows', () => {
  near(A.accPct(50, 50), 100);
  near(A.accPct(50, 60), 100, 1e-9);
  const a10 = A.accPct(50, 40), a20 = A.accPct(50, 30);
  assert.ok(a10 > a20, 'a bigger drop scores lower');
  assert.ok(a10 > 60 && a10 < 70, 'about 64.6 at ten win% points, got ' + a10);
  assert.ok(A.accPct(50, -1000) >= 0, 'never negative');
});

test('cpEq spreads mate scores so any mate beats any ordinary score', () => {
  assert.equal(A.cpEq(0), 0);
  assert.equal(A.cpEq(300), 300);
  assert.equal(A.cpEq(-300), -300);
  const m3 = A.cpEq(10000 - 3), m8 = A.cpEq(10000 - 8);
  assert.ok(m3 > 1400 && m8 > 1400, 'mate is worth more than any centipawn score');
  assert.ok(m3 > m8, 'a nearer mate is better');
  assert.ok(A.cpEq(-9997) < -1400, 'being mated is the worst thing there is');
});

test('lossPct never scores a move better than the position it was played in', () => {
  assert.equal(A.lossPct(50, 50, 20, 20), 0, 'the best move loses nothing');
  const walkedIntoMate = A.lossPct(80, 10, 30, -9999);
  assert.ok(walkedIntoMate >= 60, 'walking into mate is a loss even when the win% is flat');
  // the losing side of a decided position: the win% has nothing left to fall, so the centipawn
  // loss is what scores the move
  const decided = A.lossPct(3, 3, -800, -1200);
  assert.ok(decided > 0, 'in a lost position the centipawn loss is what counts, got ' + decided);
  assert.equal(A.lossPct(97, 97, 800, 400), 0, 'giving material back while winning is not an error');
});

test('judgeOne names the nine verdicts the way the thresholds say', () => {
  const base = { best: 'e2e4', cpBest: 20, cpPlayed: 20, wBefore: 50, wAfter: 50, alts: [], sacrifice: false, isRecapture: false, legalCount: 20 };
  const j = o => A.judgeOne({ ...base, ...o });
  assert.equal(j({ uci: 'e2e4' }).k, 'best');
  assert.equal(j({ forced: true, uci: 'a2a3' }).k, 'best', 'a forced move is never an error');
  assert.equal(j({ uci: 'a2a3', wAfter: 49 }).k, 'excellent');
  assert.equal(j({ uci: 'a2a3', wAfter: 46 }).k, 'good');
  assert.equal(j({ uci: 'a2a3', wAfter: 41 }).k, 'inacc');
  assert.equal(j({ uci: 'a2a3', wAfter: 36 }).k, 'mistake');
  assert.equal(j({ uci: 'a2a3', wAfter: 20 }).k, 'blunder');
  assert.equal(j({ uci: 'e2e4', wBefore: 80, alts: [{ uci: 'e2e4', w: 80 }, { uci: 'd2d4', w: 60 }] }).k, 'great');
  assert.equal(j({ uci: 'e2e4', wBefore: 70, wAfter: 60, sacrifice: true, alts: [{ uci: 'e2e4', w: 70 }, { uci: 'd2d4', w: 45 }] }).k, 'brilliant');
});

test('judgeOne never calls a tipped position clean', () => {
  const r = A.judgeOne({ uci: 'a2a3', best: 'e2e4', cpBest: 0, cpPlayed: -200, wBefore: 60, wAfter: 4, alts: [], legalCount: 20 });
  assert.ok(['mistake', 'blunder'].includes(r.k), 'level to lost is a mistake at least, got ' + r.k);
});

test('gameAccuracy is the lila blend of weighted mean and harmonic mean', () => {
  const winW = [50, 52, 48, 55, 40, 60, 30, 70, 20, 80, 15, 85];
  const rows = winW.map((w, i) => ({ m: { color: i % 2 ? 'b' : 'w' }, acc: 90 }));
  const out = A.gameAccuracy(winW, rows);
  near(out.w, 90, 1e-9);
  near(out.b, 90, 1e-9);
  const one = winW.map((w, i) => ({ m: { color: i % 2 ? 'b' : 'w' }, acc: i === 4 ? 20 : 95 }));   // index 4 is white
  const bad = A.gameAccuracy(winW, one);
  const bw = bad.w == null ? NaN : bad.w;   // null would mean nothing was judged, which the next line would fail on anyway
  assert.ok(bw < 90, 'one disaster pulls that side down, it is not averaged away: ' + bw);
});

test('a side with nothing judged has no accuracy, not a zero', () => {
  // Every white move came back with no line and every black move was judged. The old code wrote
  // 0 for white, which reads as the worst game ever played - the same number this file refuses to
  // produce for a single refused move.
  const winW = [50, 52, 48, 55, 40, 60, 30, 70, 20, 80, 15, 85];
  const rows = winW.map((w, i) => ({ m: { color: i % 2 ? 'b' : 'w' }, acc: i % 2 ? 90 : null }));
  const out = A.gameAccuracy(winW, rows);
  assert.equal(out.w, null, 'white has no number at all, got ' + out.w);
  near(out.b, 90, 1e-9);
});

test('gameAccuracy needs a game to score', () => {
  // This expectation used to be 100 for both sides, and that was an invented number: a game with no
  // positions, and a game of one move, were each told both players had played perfectly. Nothing was
  // measured, so the answer is that there is no accuracy - the same null a side with no judged moves
  // gets, which the store keeps and the screen prints as a dash.
  assert.deepEqual(A.gameAccuracy([], []), { w: null, b: null }, 'no positions, no accuracy');
  assert.deepEqual(A.gameAccuracy([50, 50], [{ m: { color: 'w' }, acc: 90 }]), { w: null, b: null }, 'one move is too short to measure');
});
