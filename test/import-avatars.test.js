'use strict';
// The avatar lookups are what earn the 429: this pins the politeness the import now keeps.
const test = require('node:test'), assert = require('node:assert');
const IMP = require('../src/server/import/normalize.js');

const ctx = (names) => {
  let inflight = 0, peak = 0, calls = 0;
  const getJSON = async url => {
    calls++; inflight++; peak = Math.max(peak, inflight);
    await new Promise(r => setTimeout(r, 5));
    inflight--;
    const m = /\/pub\/player\/([^/]+)$/.exec(url);
    return m && names.includes(m[1]) ? { avatar: 'https://images.chesscomfiles.com/x.png' } : {};
  };
  return { ctx: { UP: { chesscom: 'https://api.chess.com', lichess: 'https://lichess.org' }, getJSON, getText: async () => '', dataUri: async () => 'data:image/png;base64,AAA', avOk: () => true },
    stat: () => ({ peak, calls }) };
};

test('avatars are fetched two at a time, not six, and only for a capped list', async () => {
  const names = Array.from({ length: 40 }, (_, i) => 'player' + i);
  const { ctx: c, stat } = ctx(names);
  const imp = IMP.mk(c);
  const out = await imp.avatars(names);
  const { peak, calls } = stat();
  assert.ok(peak <= 2, 'at most two requests in flight, saw ' + peak);
  assert.equal(calls, IMP.AV_MAX_NAMES, 'looks up at most ' + IMP.AV_MAX_NAMES + ' names');
  assert.equal(Object.keys(out).length, IMP.AV_MAX_NAMES);
});
