'use strict';
// The engine's failure, as it is allowed to be shown.
//
// The owner's report ("the app is on the slow engine") could not be acted on because the reason went
// to a console a packaged Windows app does not have. It is written to the log and offered under the
// notice now - and the paths that carry a person's name are taken out first.
const test = require('node:test'),
  assert = require('node:assert');
const { redact } = require('../src/server/redact.js');

const ROOTS = [
  ['C:\\Users\\omar\\AppData\\Local\\Programs\\ChessLens\\resources', '<install>'],
  ['C:\\Users\\omar\\AppData\\Roaming\\ChessLens', '<data>']
];

test('the reason survives, the machine name does not', () => {
  const raw = 'spawn C:\\Users\\omar\\AppData\\Local\\Programs\\ChessLens\\resources\\engine\\stockfish.exe EACCES';
  const out = redact(raw, ROOTS);
  assert.ok(out.includes('<install>'), 'the path becomes a token: ' + out);
  assert.ok(!out.includes('omar'), 'and the name is gone: ' + out);
  assert.ok(out.includes('EACCES'), 'while the error itself is kept');
});

test('a home directory in any shape is taken out', () => {
  assert.ok(!redact('/home/sandbox/.config/chesslens/key', []).includes('sandbox'));
  assert.ok(!redact('/Users/omar/Library/Application Support/ChessLens', []).includes('omar'));
  assert.ok(!redact('C:\\Users\\omar\\Desktop\\x', []).includes('omar'));
});

test('a newline cannot break a log line in two', () => {
  assert.equal(redact('one\ntwo\r\nthree', []), 'one two three');
});

test('nothing at all is a string, not a crash', () => {
  assert.equal(redact(null, ROOTS), '');
  assert.equal(redact(undefined, ROOTS), '');
  assert.equal(redact('', ROOTS), '');
});

test('a long reason is cut to a log line', () => {
  const out = redact('x'.repeat(2000), []);
  assert.ok(out.length <= 400, 'length ' + out.length);
});
