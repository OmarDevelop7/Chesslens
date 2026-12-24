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
  assert.equal(calls, IMP.AV_MAX_NAMES, 'looks up at most ' + IMP.AV_MAX_NAMES + ' names per pass');
  // Every name asked about gets an answer back, and a name we already know costs no request: the cap
  // is on lookups, not on names, so the rest of a long list keeps its cached answer and waits its turn.
  assert.equal(Object.keys(out).length, 40, 'every name is answered');
  const before = calls;
  await imp.avatars(names);
  assert.equal(stat().calls - before, 16, 'the next pass looks up the sixteen it has not met, not the same twenty-four');
});

test('a lookup that failed is asked again, instead of being remembered as empty for ever', async () => {
  let calls = 0, fail = true;
  const imp = IMP.mk({
    UP: { chesscom: 'https://api.chess.com', lichess: 'https://lichess.org' },
    getText: async () => '',
    async getJSON(url) {
      calls++;
      if (!url.includes('/pub/player/')) return {};
      if (fail) { const e = /** @type {any} */ (new Error('upstream 429')); e.code = 'rate_limited'; throw e; }
      return { username: 'rival', country: 'https://api.chess.com/pub/country/EG' };
    }
  });
  const first = await imp.avatars(['rival']);
  assert.equal(first.rival.c, '', 'a failed lookup leaves the code empty, and never guesses one');
  // The failure is parked for ten minutes, not for the life of the process: once that window has
  // passed the name is asked again, which is what gives a row its flag back on a later import.
  const realNow = Date.now;
  try {
    fail = false;
    Date.now = () => realNow() + 11 * 60 * 1000;
    const second = await imp.avatars(['rival']);
    assert.equal(second.rival.c, 'EG', 'the retry fills the flag in');
    assert.ok(calls >= 2, 'and it took a second request to do it');
  } finally { Date.now = realNow; }
});
