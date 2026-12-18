'use strict';
// The sentences the app prints beside a move, and the two moves its summary cards pick.
//
// Both are in app/js/domain/explain.js because neither could be tested while it lived inside the
// page's own script, and both were wrong in ways only a rendered screen showed:
//  - the sentence that describes the opponent's reply named the move but not the opponent, so
//    beside a move labelled blunder it read as praise for the move the player had just made;
//  - the cards picked by raw centipawn gain, so a mate in one was worth +1 and an ordinary book
//    move outranked it.
// These tests pin the fixed behaviour, and each one fails on the code as it was.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');

const ROOT = path.join(__dirname, '..');
const CHESS_SRC = fs.readFileSync(path.join(ROOT, 'app', 'vendor', 'chess.js'), 'utf8');

// chess.js is the page's vendor script: the modules read the class off the global scope, so the
// test loads it into a context the same way the page does and hands the class to the module.
function pageContext() {
  const ctx = { console, module: { exports: {} }, exports: {} };
  ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(CHESS_SRC, ctx);
  const Chess = ctx.Chess || ctx.module.exports.Chess;
  assert.equal(typeof Chess, 'function', 'chess.js loaded');
  /** @type {any} */ (globalThis).Chess = Chess;
  return { Chess, explain: require('../app/js/domain/explain.js'), i18n: require('../app/js/i18n/index.js') };
}

// The markup wrapper a move name gets inside a sentence, with the tags taken back out: what a
// reader actually sees once the string is inserted as HTML.
const visible = html => html.replace(/<[^>]*>/g, '');

// The Italian: White takes on e5 and Black takes back with the knight, winning a knight for a pawn.
// This is the position the review found: 5.Nxe5 is a blunder, and the reason printed beside it has
// to say that the opponent is the one who wins the piece.
const BEFORE = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 5';

test('the sentence about the opponent\'s reply names the opponent as the one who wins the piece', () => {
  const { Chess, explain, i18n } = pageContext();
  const fens = [BEFORE], g = new Chess(BEFORE);
  const played = g.move({ from: 'f3', to: 'e5' });
  assert.equal(played.san, 'Nxe5', 'White takes on e5');
  fens.push(g.fen());
  const reply = g.move({ from: 'c6', to: 'e5' });
  assert.equal(reply.san, 'Nxe5', 'Black takes back on e5');
  const replyUci = reply.from + reply.to;
  // The engine's line for the position after the blunder: the recapture, from White's side.
  const ev = [[{ cp: 20, pv: [] }], [{ cp: -280, pv: [replyUci] }]];
  const row = { m: { san: 'Nxe5', color: 'w', uci: 'f3e5', cap: 'p' }, best: 'f3e5' };

  i18n.setLang('en');
  const en = explain.explainMove({ row, i: 0, ev, fens });
  assert.equal(en.length, 1, 'one sentence');
  assert.match(visible(en[0]), /opponent/i, 'English names the opponent: ' + en[0]);
  assert.match(visible(en[0]), /Nxe5/, 'and names the reply');
  assert.match(visible(en[0]), /knight/, 'and the piece it wins');
  assert.ok(!/^Nxe5/.test(visible(en[0])), 'the move is not the subject of the sentence: ' + en[0]);

  i18n.setLang('ar');
  const ar = explain.explainMove({ row, i: 0, ev, fens });
  assert.equal(ar.length, 1, 'one sentence');
  assert.match(visible(ar[0]), /الخصم/, 'Arabic names the opponent: ' + ar[0]);
  assert.match(visible(ar[0]), /Nxe5/, 'and names the reply');
  i18n.setLang('en');
});

test('every branch of the sentence builder has a subject', () => {
  const { Chess, explain, i18n } = pageContext();
  i18n.setLang('en');
  const row = { m: { san: 'Nf3', color: 'w', uci: 'g1f3', cap: undefined }, best: 'g1f3' };
  const fens = [BEFORE, BEFORE];
  // A forced mate thrown away, and a mate allowed: neither may be attributed to the opponent.
  const missed = explain.explainMove({ row, i: 0, ev: [[{ cp: 9998, pv: [] }], [{ cp: 300, pv: [] }]], fens });
  assert.deepEqual(missed, ['Missed a forced checkmate.']);
  const allowed = explain.explainMove({ row, i: 0, ev: [[{ cp: 20, pv: [] }], [{ cp: -9999, pv: [] }]], fens });
  assert.deepEqual(allowed, ['This move allows checkmate.']);
  // The ordinary swing names the side it belongs to.
  const swing = explain.explainMove({ row, i: 0, ev: [[{ cp: 20, pv: [] }], [{ cp: -280, pv: [] }]], fens });
  assert.match(visible(swing[0]), /^White lost 3\.0 points/, 'the side is the subject: ' + swing[0]);
});
