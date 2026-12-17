'use strict';
// The page is a lot of JavaScript inside index.html with no build step, so a stray brace is a
// blank window and nothing catches it before a user does. This compiles the inline blocks, and
// drives the page's own PGN parser against the chess.js that ships in the same file.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
// chess.js is its own file now, served at /vendor/chess.js; the page's other inline script stays here.
const CHESS_SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'chess.js'), 'utf8');

test('every script the page runs parses, and none of them is inline', () => {
  assert.equal(blocks.length, 0, 'the page has no inline script left');
  for (const src of [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map(m => m[1])) {
    // One copy of the import logic is shared with the server, so it is served from src/, not app/.
    const file = src === '/implib.js'
      ? path.join(__dirname, '..', 'src', 'server', 'import', 'normalize.js')
      : path.join(__dirname, '..', 'app', src.replace(/^\//, ''));
    assert.ok(fs.existsSync(file), src + ' is a file the page loads');
  }
  // A stray brace in either of these is a blank window, so both are compiled here.
  assert.doesNotThrow(() => new vm.Script(CHESS_SRC, { filename: 'app/vendor/chess.js' }), 'the vendored chess.js parses');
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'main.js'), 'utf8'), { filename: 'app/js/main.js' }), 'the bootstrap parses');
});

test('the judgement maths is a separate file the page loads', () => {
  assert.match(html, /<script src="\/analysis\.js"><\/script>/, 'the page loads analysis.js');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.ok(app.includes("const MODE='app'"), 'the page script is in app.js');
  assert.ok(html.indexOf('<script src="/analysis.js">') < html.indexOf('<script src="/app.js">'), 'analysis.js loads before it');
  assert.ok(app.includes("document.querySelector('meta[name=cl-token]')"), 'the token comes from the page, not the script text');
  const a = require('../app/analysis.js');
  for (const k of ['winPct', 'accPct', 'lossPct', 'judgeOne', 'gameAccuracy', 'cpEq'])
    assert.equal(typeof a[k], 'function', k + ' is exported');
});

// The page keeps chess.js and its own parser in the same file, so the parser can be run here:
// chess.js first, then the one function lifted out of the page script.
function pageContext() {
  const ctx = { console, module: { exports: {} }, exports: {} };
  ctx.globalThis = ctx; vm.createContext(ctx);
  const chess = CHESS_SRC;
  assert.ok(chess, 'chess.js is in the page');
  vm.runInContext(chess, ctx);
  const Chess = ctx.Chess || ctx.module.exports.Chess;
  assert.equal(typeof Chess, 'function', 'chess.js loaded');
  const page = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const at = page.indexOf('function parse(txt){');
  let depth = 0, end = at;
  for (let i = page.indexOf('{', at); i < page.length; i++) {
    if (page[i] === '{') depth++;
    else if (page[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  ctx.Chess = Chess;
  ctx.L = (ar, en) => en;              // the page's translation helper
  ctx.$ = () => ({ textContent: '{}' });
  vm.runInContext(page.slice(at, end), ctx);
  return ctx;
}

test('parse() reads a PGN into positions and moves', () => {
  const ctx = pageContext();
  const P = ctx.parse('[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 *');
  assert.equal(P.moves.length, 5);
  assert.equal(P.fens.length, 6, 'one position before the first move, then one per move');
  assert.equal(P.moves[0].san, 'e4');
  assert.equal(P.moves[2].san, 'Nf3');
  assert.equal(P.moves[0].uci, 'e2e4');
  assert.equal(P.moves[1].color, 'b');
  assert.equal(P.fens[0], 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
});

test('parse() accepts the castling some exporters write with zeros', () => {
  const ctx = pageContext();
  const P = ctx.parse('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0 *');
  assert.equal(P.moves.length, 7);
  assert.equal(P.moves[6].san, 'O-O', 'the zero form is normalised to the letter form');
});

test('parse() says the PGN is bad instead of throwing something unreadable', () => {
  const ctx = pageContext();
  assert.throws(() => ctx.parse('this is not a game'), /Invalid or empty PGN/);
  assert.throws(() => ctx.parse(''), /Invalid or empty PGN/);
});

test('the page scripts are files the browser can cache, not inline text', () => {
  for (const f of ['app.js', 'clui.js']) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
    assert.ok(code.length > 1000, f + ' has the page code');
    assert.doesNotThrow(() => new vm.Script(code, { filename: f }), f + ' parses');
    assert.ok(!code.includes('%%TOKEN%%'), 'no token placeholder left in ' + f);
  }
});
