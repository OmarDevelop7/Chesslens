'use strict';
// F10: the store's integrity details, each of which was a way for a file to be trusted when it
// should not have been - or for the app to promise a write that a power cut had already undone.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { seal, open, AAD_WRITE, aadV2 } = require('../src/server/store/crypto.js');
const { makeStore } = require('../src/server/store/library-store.js');

const KEY = Buffer.alloc(32, 7);
const GAME = id => ({ id, pgn: '1. e4 e5 *', ev: [[{ cp: 10, pv: ['e2e4'] }]], pm: [{}], w: 'A', b: 'B' });

test('a file sealed as v1 opens, and so does one sealed as v2 for its own id', async () => {
  const one = seal(KEY, GAME('a1'), AAD_WRITE);
  assert.deepEqual(open(KEY, one, [aadV2('game', 'a1'), AAD_WRITE]), GAME('a1'), 'v1 opens with the v1 value');

  const two = seal(KEY, GAME('a1'), aadV2('game', 'a1'));
  assert.deepEqual(open(KEY, two, [aadV2('game', 'a1'), AAD_WRITE]), GAME('a1'), 'a v2 file opens for its own id');
  assert.throws(() => open(KEY, two, [aadV2('game', 'b2')]), 'and not for another id');
});

test('a game file whose contents belong to another game is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-store-'));
  const st = makeStore(dir, { enc: b => b, dec: b => b });
  await st.putGame(GAME('aaa'));
  // Swap the ciphertext: aaa's file now sits under bbb's name.
  fs.copyFileSync(path.join(dir, 'games', 'aaa.enc'), path.join(dir, 'games', 'bbb.enc'));
  assert.equal(st.game('bbb'), null, 'the id inside the file is not the id that was asked for');
});

test('the wipe route needs the word in the body', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-wipe-'));
  const { start } = require('../src/server/index.js');
  const srv = await start({ root: path.join(__dirname, '..', 'app'), engine: path.join(os.tmpdir(), 'no-engine'), dataDir: dir });
  const base = `http://127.0.0.1:${srv.port}`;
  const call = (p, opt = {}) => fetch(base + p, { ...opt, headers: { 'x-cl-token': srv.token, 'content-type': 'application/json' } });
  try {
    assert.equal((await call('/api/wipe', { method: 'POST', body: '{}' })).status, 400, 'a bare POST is refused');
    assert.equal((await call('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'no' }) })).status, 400, 'the wrong word is refused');
    assert.equal((await call('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'WIPE' }) })).status, 200, 'the right word is accepted');
  } finally {
    srv.close();
  }
});
