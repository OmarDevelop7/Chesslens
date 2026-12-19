'use strict';
// The numbers on the statistics screen. Every one of them is a claim the user reads.
const test = require('node:test'), assert = require('node:assert');
const { statsFrom, accuracyOf } = require('../app/js/domain/stats.js');

const g = (o) => Object.assign({ id: 'x', w: 'Omar', b: 'Karim', res: '1-0', open: 'Italian Game', S: { aw: 80, ab: 70, cw: { mistake: 1, blunder: 0 }, cb: { mistake: 2, blunder: 1 }, pw: [1, 2, 3], pb: [4, 5, 6] } }, o);
const NAMES = ['omar'];

test('accuracy reads both shapes a game can carry', () => {
  assert.deepEqual(accuracyOf({ S: { aw: 88, ab: 70 } }), [88, 70]);
  assert.deepEqual(accuracyOf({ S: 78 }), [78, 22]);
  assert.equal(accuracyOf({}), null);
  assert.equal(accuracyOf(null), null);
});

test('wins, draws and losses are counted from the side you played', () => {
  const games = [
    g({ id: '1', res: '1-0' }),                        // white, won
    g({ id: '2', res: '0-1' }),                        // white, lost
    g({ id: '3', res: '1/2-1/2' }),                    // draw
    g({ id: '4', res: '0-1', w: 'Karim', b: 'Omar' }), // black, won
    g({ id: '5', res: '1-0', w: 'Karim', b: 'Omar' })  // black, lost
  ];
  const s = statsFrom(games, NAMES);
  assert.equal(s.n, 5);
  assert.equal(s.W, 2);
  assert.equal(s.Dr, 1);
  assert.equal(s.Lo, 2);
  assert.equal(s.U, 0);
});

test('a game with no result is neither a win nor a loss', () => {
  const s = statsFrom([g({ res: '*' }), g({ res: '' })], NAMES);
  assert.equal(s.W + s.Dr + s.Lo, 0);
  assert.equal(s.U, 2, 'counted apart, not as losses');
  assert.equal(s.n, 2);
});

test('the average is of the accuracy on your side only', () => {
  const games = [g({ id: '1', S: { aw: 90, ab: 60 } }), g({ id: '2', w: 'Karim', b: 'Omar', S: { aw: 50, ab: 70 } })];
  const s = statsFrom(games, NAMES);
  assert.equal(s.avgAcc, 80, '(90 + 70) / 2');
});

test('an old single-number game does not poison the average', () => {
  const s = statsFrom([g({ id: '1', S: 80 }), g({ id: '2', S: { aw: 90, ab: 60 } })], NAMES);
  assert.equal(s.avgAcc, 85);
  assert.ok(Number.isFinite(s.bigPerGame), 'and the mistake figure is a number: ' + s.bigPerGame);
});

test('big mistakes are the ones on your side, per game', () => {
  const s = statsFrom([g({ id: '1', S: { aw: 80, ab: 70, cw: { mistake: 2, blunder: 1 }, cb: { mistake: 9, blunder: 9 } } })], NAMES);
  assert.equal(s.bigPerGame, 3, '2 mistakes + 1 blunder, not the opponent\'s');
});

test('mistakes by phase add up and share out', () => {
  const s = statsFrom([g({ id: '1', S: { aw: 80, ab: 70, pw: [1, 2, 3], pb: [9, 9, 9] } })], NAMES);
  assert.deepEqual(s.phase, [1, 2, 3]);
  assert.equal(s.phaseTotal, 6);
});

test('openings are grouped, and a variation counts for its opening', () => {
  const games = [
    g({ id: '1', open: 'Italian Game: Giuoco Piano', res: '1-0' }),
    g({ id: '2', open: 'Italian Game: Two Knights', res: '0-1' }),
    g({ id: '3', open: 'Sicilian Defense', res: '1/2-1/2' })
  ];
  const s = statsFrom(games, NAMES);
  assert.equal(s.openings['Italian Game'].n, 2, 'both variations under one opening');
  assert.equal(s.openings['Italian Game'].s, 1, 'one win, one loss');
  assert.equal(s.openings['Sicilian Defense'].s, 0.5);
});

test('the trend runs oldest to newest', () => {
  const games = [g({ id: '1', S: { aw: 60, ab: 60 } }), g({ id: '2', S: { aw: 90, ab: 60 } })];
  const s = statsFrom(games, NAMES);
  assert.deepEqual(s.trend, [90, 60], 'the list is newest first, so the trend reads it oldest first');
});

test('games that are not yours are not counted', () => {
  const s = statsFrom([g({ w: 'A', b: 'B' })], NAMES);
  assert.equal(s.n, 0, 'a game you are not in is left out');
  assert.equal(s.avgAcc, 0);
});

test('with no username set, each game says which side was yours', () => {
  const games = [
    g({ id: '1', me: 'w', res: '1-0' }),
    g({ id: '2', me: 'b', w: 'Karim', b: 'Omar', res: '1-0' }),   // black, lost
    g({ id: '3', res: '1-0' })                                     // no side recorded
  ];
  const s = statsFrom(games, [], undefined, true);
  assert.equal(s.n, 2, 'the game with no recorded side is not counted');
  assert.equal(s.W, 1);
  assert.equal(s.Lo, 1);
});

test('a username still wins over the recorded side', () => {
  const s = statsFrom([g({ id: '1', me: 'b', res: '1-0' })], NAMES, undefined, true);
  assert.equal(s.W, 1, 'Omar is White in that game, whatever the entry says');
});
