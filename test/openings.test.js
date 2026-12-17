'use strict';
// The opening name under the board. It comes from the book bundled in the page, so the test reads
// that same book: a name the app shows is a claim about the game, and it has to match the moves.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { openingOf, prefixSet } = require('../app/openings.js');

// The book is its own file now: a script that assigns window.CL_OPENINGS. Read it as data.
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'data', 'openings.js'), 'utf8');
const book = JSON.parse(src.slice(src.indexOf('=') + 1).trim().replace(/;$/, ''));
const prefixes = prefixSet(book);

test('the bundled book is a book', () => {
  const keys = Object.keys(book);
  assert.ok(keys.length > 2000, 'entries: ' + keys.length);
  assert.ok(keys.every(k => /^[a-hKQRBNOo0-9x=+#-][^ ]*( [^ ]+)*$/.test(k)), 'keys are move sequences');
  assert.ok(Object.values(book).every(v => typeof v === 'string' && v.length && /^[A-E]\d\d /.test(v)), 'values are names with an ECO code');
});

test('the moves name the opening', () => {
  assert.match(openingOf('e4 e5 Nf3 Nc6 Bb5'.split(' '), book, prefixes), /^C6\d Ruy Lopez/);
  assert.match(openingOf('d4 d5 c4 e6 Nc3 Nf6'.split(' '), book, prefixes), /^D\d\d /);
  assert.match(openingOf('e4 c5'.split(' '), book, prefixes), /^B2\d Sicilian/);
  assert.match(openingOf('e4 e5 Nf3 Nc6 Bc4 Bc5'.split(' '), book, prefixes), /^C5\d /);
});

test('the longest name the book knows wins, not the first', () => {
  const short = openingOf('e4 e5'.split(' '), book, prefixes);
  const long = openingOf('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'.split(' '), book, prefixes);
  assert.ok(short && long);
  assert.notEqual(short, long, 'the longer line is named more precisely');
});

test('a game that leaves the book keeps the last name it had', () => {
  const line = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 Qe2 b5 Bb3 Be7 a4 b4'.split(' ');
  const name = openingOf(line, book, prefixes);
  assert.match(name, /^C\d\d /, 'still an opening name, not empty: ' + name);
});

test('an empty game has no name, and a first move the book knows does', () => {
  assert.equal(openingOf([], book, prefixes), '');
  assert.match(openingOf('a3'.split(' '), book, prefixes), /^A00 Anderssen/);
  assert.equal(openingOf('e4'.split(' '), book, prefixes), book['e4']);
});

test('a name is never invented for a position the book does not have', () => {
  // a move that is not in the book at all stops the walk at the first move
  assert.equal(openingOf('Nh3'.split(' '), book, prefixes), book['Nh3'] || '');
});
