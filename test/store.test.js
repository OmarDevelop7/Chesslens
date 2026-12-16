'use strict';
// The store is the only place games live, so its round-trip is worth a real test: what goes in
// comes back, the index leaves the heavy parts out, and nothing is dropped for being old.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { makeStore } = require('../server.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cl-store-'));
const game = (id, extra = {}) => ({
  id, pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 20, pv: ['e2e4'] }]],
  pm: [{}], meta: { w: 'White', b: 'Black', av: { w: 'data:image/png;base64,AAA', b: '' } }, ...extra
});

test('a game survives a save and a reload', () => {
  const d = dir();
  const a = makeStore(d);
  a.putGame(game('g1'));
  const b = makeStore(d);
  assert.deepEqual(b.game('g1').pgn, game('g1').pgn);
  assert.deepEqual(b.game('g1').ev, game('g1').ev);
  assert.deepEqual(b.game('g1').meta.av, game('g1').meta.av, 'the open game keeps its avatars');
});

test('the index leaves out the body and the avatars', () => {
  const d = dir();
  const s = makeStore(d);
  s.putGame(game('g1'));
  const g = s.index().games[0];
  assert.equal(g.pgn, undefined, 'no pgn in the index');
  assert.equal(g.ev, undefined, 'no evaluations in the index');
  assert.equal(g.meta.av, undefined, 'no avatars in the index');
  assert.equal(g.meta.w, 'White', 'the rest of the header is still there');
});

test('the library keeps every game, however many are saved', () => {
  const d = dir();
  const s = makeStore(d);
  for (let i = 0; i < 250; i++) s.putGame(game('g' + i));
  assert.equal(s.index().games.length, 250, 'nothing was evicted');
  assert.ok(s.game('g0'), 'the first game is still there');
  assert.ok(s.game('g249'), 'the last game is there');
});

test('saving the same id twice replaces it instead of duplicating', () => {
  const d = dir();
  const s = makeStore(d);
  s.putGame(game('same'));
  s.putGame(game('same', { pgn: '[White "b"]\n\n1. d4 *' }));
  assert.equal(s.index().games.length, 1);
  assert.match(s.game('same').pgn, /d4/);
});

test('settings survive a reload', () => {
  const d = dir();
  const a = makeStore(d);
  a.setSettings({ lang: 'ar', theme: 'dark' });
  assert.deepEqual(makeStore(d).index().settings, { lang: 'ar', theme: 'dark' });
});
