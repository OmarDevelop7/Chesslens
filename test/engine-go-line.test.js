'use strict';
// F06: the `go` line. UCI takes searchmoves as a space-separated list of moves; the old code
// concatenated the array straight into the string, so two moves went out as "a2a3,b2b3" - one
// unknown move to the engine, which ignores it and searches everything. A call that asked to
// restrict the search to two moves silently searched none. No binary is needed to check a line.
const test = require('node:test'),
  assert = require('node:assert');
const { goLine } = require('../src/server/engine/uci.js');

test('the go line is built the way UCI reads it', () => {
  assert.equal(goLine(18, 0, undefined), 'go depth 18', 'no restriction, no movetime');
  assert.equal(goLine(12, 900, undefined), 'go depth 12 movetime 900', 'a time cap and nothing else');
  assert.equal(goLine(18, 0, ['e2e4']), 'go depth 18 searchmoves e2e4', 'one move');
  assert.equal(goLine(18, 0, ['e2e4', 'd2d4']), 'go depth 18 searchmoves e2e4 d2d4', 'two moves, space separated');
  assert.equal(goLine(18, 0, 'e2e4 d2d4'), 'go depth 18 searchmoves e2e4 d2d4', 'a string is taken as it is');
  assert.equal(goLine(18, 0, []), 'go depth 18', 'an empty list is no restriction, not a trailing keyword');
  assert.equal(goLine(18, 0, ['', 'e2e4']), 'go depth 18 searchmoves e2e4', 'empty entries are dropped');
});
