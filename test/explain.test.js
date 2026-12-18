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

test('a mate in one is picked over an ordinary book move', () => {
  const { explain } = pageContext();
  // 1.e4 gains a fifth of a pawn, 1...e5 walks into mate in two, 2.Nd5# closes the mate.
  const ev = [[{ cp: 0 }], [{ cp: 20 }], [{ cp: 9998 }], [{ cp: 9999 }]];
  const rows = [{ m: { color: 'w' } }, { m: { color: 'b' } }, { m: { color: 'w' } }];
  const pick = explain.pickBestWorst(ev, rows);
  assert.equal(pick.best, 2, 'the mate, not the book move: gains ' + JSON.stringify(pick.gains));
  assert.equal(pick.worst, 1, 'walking into mate is the worst move of the three');
  // The raw centipawn difference this replaces: +20 for the book move, +1 for the mate.
  assert.equal(ev[1][0].cp - ev[0][0].cp, 20);
  assert.equal(ev[3][0].cp - ev[2][0].cp, 1);
});

test('being mated is the worst move of the game', () => {
  const { explain } = pageContext();
  // White drops a queen; Black then walks into mate instead of taking the queen.
  const ev = [[{ cp: 0 }], [{ cp: -900 }], [{ cp: 9999 }]];
  const rows = [{ m: { color: 'w' } }, { m: { color: 'b' } }];
  const pick = explain.pickBestWorst(ev, rows);
  assert.equal(pick.worst, 1, 'the mate is the worst move: gains ' + JSON.stringify(pick.gains));
  assert.ok(pick.gains[1] < -2000, 'a mate score is not a centipawn score: ' + pick.gains[1]);
});

test('the picker clamps an ordinary score the way the accuracy code does', () => {
  const { explain } = pageContext();
  const judge = require('../app/js/domain/judge.js');
  assert.equal(judge.cpRank(120), 120, 'a normal score is its own value');
  assert.equal(judge.cpRank(2000), 1500, 'a won position is clamped where the win% curve clamps');
  assert.equal(judge.cpRank(-2000), -1500);
  assert.ok(judge.cpRank(9999) > 1500, 'a mate is worth more than any clamped score');
  assert.ok(judge.cpRank(-9999) < -1500);
  // White is 22 points up and gives 12 of them back, then later loses 7 in a position still being
  // played. Raw centipawns make the giveaway in the won position the worst move of the game at
  // -12.0 against -7.0; clamped it is worth -5.0 and the real loss is worse.
  const ev = [[{ cp: 2200 }], [{ cp: 1000 }], [{ cp: 1000 }], [{ cp: 300 }]];
  const rows = [{ m: { color: 'w' } }, { m: { color: 'b' } }, { m: { color: 'w' } }];
  const pick = explain.pickBestWorst(ev, rows);
  assert.deepEqual(pick.gains, [-500, 0, -700], 'clamped gains');
  assert.equal(pick.worst, 2, 'the real loss, not the giveaway in the won position');
  assert.equal(pick.best, 1);
});

test('the mistake text carries the direction wrapper and no visible markup', () => {
  const { Chess, explain, i18n } = pageContext();
  const fens = [BEFORE], g = new Chess(BEFORE);
  g.move({ from: 'f3', to: 'e5' });
  fens.push(g.fen());
  const reply = g.move({ from: 'c6', to: 'e5' });
  const ev = [[{ cp: 20, pv: [] }], [{ cp: -280, pv: [reply.from + reply.to] }]];
  const row = { m: { san: 'Nxe5', color: 'w', uci: 'f3e5', cap: 'p' }, best: 'f3e5' };
  for (const lang of ['en', 'ar']) {
    i18n.setLang(lang);
    const html = explain.explainMove({ row, i: 0, ev, fens })[0];
    assert.match(html, /<bdi dir="ltr">Nxe5<\/bdi>/, lang + ': the SAN keeps its direction');
    const text = visible(html);
    assert.ok(!/[<>]/.test(text), lang + ': no tag left visible: ' + text);
    assert.ok(!/&lt;|&gt;|&quot;|&#39;|&amp;lt;/.test(text), lang + ': nothing is escaped into view: ' + text);
  }
  i18n.setLang('en');
});

test('the page inserts the sentence as markup at every place it prints one', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app', 'app.js'), 'utf8');
  assert.ok(!/esc\(\s*why\(/.test(app), 'no call site escapes the sentence builder');
  const sites = app.match(/\$\{why\(i\)\[0\]\}/g) || [];
  assert.equal(sites.length, 3, 'the summary, the mistakes tab and the exercise hint all print it');
  // The builder is not in the page any more: it lives where a test can reach it.
  assert.match(app, /^import \{[^}]*explainMove[^}]*\} from '\.\/js\/domain\/explain\.js';$/m);
});
