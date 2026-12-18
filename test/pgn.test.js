'use strict';
// The page's PGN parser, driven directly: the cases the brief names that nothing covered yet.
//
// The parser is app/js/domain/pgn.js now; chess.js is still the page's vendor script. This covers
// the cases the brief names: a game that starts from a [FEN] header, and a file holding more than
// one game.
//
// The multi-game test used to pin the old behaviour, which kept the last game and dropped the rest
// without a word. He chose to refuse a file that holds more than one game, so the test now pins the
// refusal. A single game still has to parse exactly as it did, and there is a test for that beside
// it, so the fix cannot quietly become "refuse more".
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
// chess.js is its own file now, served at /vendor/chess.js; the page's other inline script stays here.
const CHESS_SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'chess.js'), 'utf8');

// chess.js is the page's vendor script and the parser reads it from the global scope, so the
// test loads chess.js the same way and then requires the parser module itself.
function pageContext() {
  const ctx = { console, module: { exports: {} }, exports: {} };
  ctx.globalThis = ctx; vm.createContext(ctx);
  const chess = CHESS_SRC;
  assert.ok(chess, 'chess.js is in the page');
  vm.runInContext(chess, ctx);
  const Chess = ctx.Chess || ctx.module.exports.Chess;
  assert.equal(typeof Chess, 'function', 'chess.js loaded');
  globalThis.Chess = Chess;
  return require('../app/js/domain/pgn.js');
}

const START_FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

test('a game that starts from a [FEN] header begins at that position', () => {
  const page = pageContext();
  const pgn = `[Event "Test"]\n[SetUp "1"]\n[FEN "${START_FEN}"]\n\n4. Ng5 Bc5 5. Nxf7 *`;
  const out = page.parse(pgn);
  assert.equal(out.fens[0], START_FEN, 'the first position is the header FEN, not the initial array');
  assert.equal(out.moves.length, 3, 'three moves were read');
  assert.deepEqual(out.moves.map(m => m.san), ['Ng5', 'Bc5', 'Nxf7']);
  assert.equal(out.moves[0].color, 'w', 'white moves first, as the FEN says');
  assert.equal(out.fens.length, out.moves.length + 1, 'one position before each move, plus the end');
});

test('a [FEN] game whose moves do not fit the position is refused, not half-read', () => {
  const page = pageContext();
  // Black to move, but the moves are white's: the parser must say the PGN is bad.
  const pgn = `[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1"]\n\n1. e4 e5 *`;
  assert.throws(() => page.parse(pgn), /Invalid or empty PGN/);
});

test('a file holding two games is refused, and says so', () => {
  const page = pageContext();
  const pgn = '[Event "A"]\n\n1. e4 e5 2. Nf3 *\n\n[Event "B"]\n\n1. d4 d5 2. c4 *';
  assert.throws(() => page.parse(pgn), /more than one game/, 'the refusal names the problem');
});

test('material adds up to a number on a real position, and the king is in the table', () => {
  const page = pageContext();
  for (const t of ['p', 'n', 'b', 'r', 'q', 'k']) assert.equal(typeof page.VAL[t], 'number', 'VAL has an entry for ' + t);
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  assert.equal(page.mat(start, 'w'), 0, 'the starting position is level for white');
  assert.equal(page.mat(start, 'b'), 0, 'and level for black');
  const afterE4E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  assert.equal(page.mat(afterE4E5, 'w'), 0, 'two pawn moves leave it level');
  for (const fen of [start, afterE4E5, '4k3/8/3p4/4N3/8/8/8/4K3 w - - 0 1']) {
    assert.ok(Number.isFinite(page.mat(fen, 'w')) && Number.isFinite(page.mat(fen, 'b')), 'mat is a number on ' + fen);
  }
});

test('a knight left hanging counts as losing material, which is how a sacrifice is judged', () => {
  const page = pageContext();
  // White's knight on e5 is attacked by the d6 pawn and defended by nothing.
  const before = '4k3/8/3p4/4N3/8/8/8/4K3 w - - 0 1';
  const after = '4k3/8/8/4p3/8/8/8/4K3 b - - 0 1';
  // mat() is the balance for that colour, not that side's own total: white minus black.
  assert.equal(page.mat(before, 'w'), 2, 'white is a knight up before the capture');
  assert.equal(page.mat(after, 'w'), -1, 'and a pawn down after it');
  assert.equal(page.losesMaterial(before, after, 'w'), true, 'losing the knight is losing material');
  assert.equal(page.losesMaterial(before, after, 'b'), false, 'black gained it, so black lost nothing');
  // A queen for a queen is not a sacrifice, and neither is a pawn for a pawn.
  const queenTrade = ['4k3/8/8/3q4/3Q4/8/8/4K3 w - - 0 1', '4k3/8/8/3Q4/8/8/8/4K3 b - - 0 1'];
  assert.equal(page.losesMaterial(queenTrade[0], queenTrade[1], 'w'), false, 'an even trade loses nothing');
});

test('one game on its own still parses exactly as before', () => {
  const page = pageContext();
  const pgn = '[Event "One"]\n[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 Nc6 *';
  const out = page.parse(pgn);
  assert.equal(out.hd.Event, 'One', 'the header is read');
  assert.deepEqual(out.moves.map(m => m.san), ['e4', 'e5', 'Nf3', 'Nc6'], 'every move, in order');
  assert.equal(out.fens.length, 5, 'one position before each move, plus the end');
  assert.equal(out.moves[0].color, 'w');
});

test('two games with no headers between them are refused rather than guessed at', () => {
  const page = pageContext();
  assert.throws(() => page.parse('1. e4 e5 *\n\n1. d4 d5 *'), /Invalid or empty PGN/);
});

test('an empty or whitespace-only PGN is refused with the message the page shows', () => {
  const page = pageContext();
  for (const bad of ['', '   \n\n  ', '[Event "only a header"]']) {
    assert.throws(() => page.parse(bad), /Invalid or empty PGN/, JSON.stringify(bad) + ' is refused');
  }
});

// Notepad writes a byte-order mark in front of a UTF-8 file, and Windows users save their PGNs
// with it. chess.js read the mark as part of the first tag and refused the whole file, so the
// reader was told their own game was invalid. The mark is not part of the game: it goes first.
test('a PGN saved with a UTF-8 BOM reads exactly like the same file without one', () => {
  const page = pageContext();
  const pgn = '[Event "Saved in Notepad"]\n[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 Nc6 *';
  const plain = page.parse(pgn);
  const marked = page.parse('\uFEFF' + pgn);
  assert.deepEqual(marked.moves.map(m => m.san), plain.moves.map(m => m.san), 'the same moves');
  assert.deepEqual(marked.fens, plain.fens, 'the same positions');
  assert.equal(marked.hd.Event, 'Saved in Notepad', 'and the header is read, not swallowed by the mark');
});

test('a BOM does not hide a second game from the check that refuses one', () => {
  const page = pageContext();
  const two = '\uFEFF[Event "A"]\n\n1. e4 e5 *\n\n[Event "B"]\n\n1. d4 d5 *';
  assert.throws(() => page.parse(two), /more than one game/, 'still refused, with the reason');
});

// chess.js only reads the header block when an empty line ends it. Hand-written PGNs and a few
// exporters leave that line out, and the whole game came back as "invalid or empty".
test('a PGN with no blank line between the headers and the moves is read, not refused', () => {
  const page = pageContext();
  const pgn = '[Event "No blank line"]\n[White "A"]\n[Black "B"]\n1. e4 e5 2. Nf3 Nc6 *';
  const out = page.parse(pgn);
  assert.deepEqual(out.moves.map(m => m.san), ['e4', 'e5', 'Nf3', 'Nc6'], 'every move is read');
  assert.equal(out.hd.Event, 'No blank line', 'and so is the header');
  assert.equal(out.fens.length, 5, 'one position before each move, plus the end');
});

test('the blank line a good file already has is left exactly as it was', () => {
  const page = pageContext();
  // Two blank lines, a comment line before the moves, and CRLF endings: none of them is a reason
  // to rewrite the file, and the moves still have to come out the same.
  for (const pgn of [
    '[Event "Two blanks"]\n\n\n1. e4 e5 *',
    '[Event "Comment first"]\n\n{ a note }\n1. e4 e5 *',
    '[Event "CRLF"]\r\n\r\n1. e4 e5 *',
  ]) {
    assert.deepEqual(page.parse(pgn).moves.map(m => m.san), ['e4', 'e5'], pgn.replace(/\r?\n/g, '|'));
  }
});
