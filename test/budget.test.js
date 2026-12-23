'use strict';
// The two passes of an analysis, and the clock they are given.
//
// A verdict is a claim about a move, and the number printed beside the accuracy is the depth the
// reader is told the claims rest on. The re-check pass judges the flagged moves, so it can never be
// given less time than the pass it is checking: it used to get a flat 2.5-4s while the first pass at
// Max had 15s, and the "double-check" came back shallower than the figures it was checking.
const test = require('node:test'),
  assert = require('node:assert');
const { BUDGET, mainBudget, recheckDepth, recheckBudget } = require('../app/js/domain/budget.js');

const CAP = 1500000; // the game-wide wall clock the analysis runs under
const LEVELS = [18, 22, 26, 30];

test('the re-check gets at least the time the first pass had, at every level', () => {
  for (const d of LEVELS) {
    for (const flagged of [3, 30, 120]) {
      const first = mainBudget(d, flagged, CAP);
      const second = recheckBudget(d, recheckDepth(d, true), { flagged, cap: CAP, native: true, cores: 4 });
      assert.ok(
        second >= first,
        'depth ' + d + ', ' + flagged + ' flagged: re-check ' + second + 'ms is not less than the pass ' + first + 'ms'
      );
    }
  }
});

test('a long game cannot squeeze the re-check below the level it is judging', () => {
  // The first pass divides the cap across every position, so a 200-position game searches each one
  // for less time. The re-check only sees the flagged ones and must not fall under the same floor.
  const long = 200;
  const first = mainBudget(30, long, CAP);
  const second = recheckBudget(30, recheckDepth(30, true), { flagged: 40, cap: CAP, native: true, cores: 2 });
  assert.ok(second >= first, 're-check ' + second + 'ms against the pass ' + first + 'ms');
  assert.ok(second >= 800, 'and never under the floor the engine needs to say anything');
});

test('the re-check asks for a deeper search than the pass it checks, and never above the ceiling', () => {
  for (const d of LEVELS) {
    const deeper = recheckDepth(d, true);
    assert.ok(deeper >= d, 'depth ' + d + ' re-checks at ' + deeper);
    assert.ok(deeper <= 30, 'and stays inside the engine ceiling: ' + deeper);
  }
  assert.equal(recheckDepth(30, true), 30, 'at the ceiling it is the ceiling, not 34');
});

test('the in-page engine is not asked for a deeper level than it has', () => {
  assert.equal(recheckDepth(18, false), 20);
  assert.ok(recheckDepth(12, false) <= 20, 'the wasm ladder tops out at 20');
  const first = mainBudget(18, 40, CAP);
  const second = recheckBudget(18, recheckDepth(18, false), { flagged: 40, cap: CAP, native: false, cores: 2 });
  assert.ok(second >= first, 'the in-page re-check is not shorter than its pass');
});

test('the budget table is the one the depth control offers', () => {
  assert.deepEqual(Object.keys(BUDGET).map(Number), LEVELS, 'a level with no budget would be searched at the default');
  for (const d of LEVELS) assert.ok(BUDGET[d] > 0, 'level ' + d + ' has a budget');
});

test('the flat budget the re-check used to get is not enough at Max, and that is what this guards', () => {
  // What the page handed the re-check before this change: max(800, min(4000, 600 * cores)).
  const flat = Math.max(800, Math.min(4000, 600 * 4));
  const first = mainBudget(30, 30, CAP);
  assert.ok(flat < first, 'the old ' + flat + 'ms was shorter than the ' + first + 'ms pass it was checking');
  assert.ok(recheckBudget(30, 34, { flagged: 30, cap: CAP, native: true, cores: 4 }) >= first, 'and the re-check is not shorter now');
});
