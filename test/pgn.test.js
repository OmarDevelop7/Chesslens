'use strict';
// The page's PGN parser, driven directly: the cases the brief names that nothing covered yet.
//
// The parser is app/js/domain/pgn.js now; chess.js is still the page's vendor script. This covers
// the cases the brief names: a game that starts from a [FEN] header, and a file holding more than
// one game.
//
// The multi-game test asserts what the code does today, not what it should do. Today it keeps the
// last game and silently drops the others, which is reported as a defect rather than fixed here:
// a characterization test that quietly encodes a fix would hide the behaviour change it is
// supposed to catch.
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

test('a file holding two games gives back one game: the last one', () => {
  const page = pageContext();
  const pgn = '[Event "A"]\n\n1. e4 e5 2. Nf3 *\n\n[Event "B"]\n\n1. d4 d5 2. c4 *';
  const out = page.parse(pgn);
  // Current behaviour, and it is wrong for the user: the first game is dropped without a word.
  assert.equal(out.hd.Event, 'B', 'the header that survives is the second game\'s');
  assert.deepEqual(out.moves.map(m => m.san), ['d4', 'd5', 'c4'], 'the moves are the second game\'s');
  assert.equal(out.moves.length, 3, 'the first game\'s three moves are gone');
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
