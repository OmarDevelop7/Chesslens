'use strict';
// The import allow-list is the app's only network. It checked the URL it asked for, not where a
// redirect landed, so an upstream that answered with a Location to another host had us read it.
const test = require('node:test'), assert = require('node:assert');
const { makeNet } = require('../src/server/net/upstream.js');

const reply = (url, body) => ({ ok: true, url, headers: new Map(), text: async () => JSON.stringify(body), json: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });

test('a redirect to a host that is not on the list is refused, not read', async () => {
  const imp = makeNet(async url => reply('https://evil.example/take', { username: 'x' }));
  await assert.rejects(imp.accountChesscom('someone'), e => e.code === 'blocked_host', 'the answer was not trusted');
});

test('the host we asked is still fine', async () => {
  let asked = 0;
  const imp = makeNet(async url => { asked++; return reply(url, { username: 'someone', stats: {} }); });
  try { await imp.accountChesscom('someone'); } catch (e) { assert.notEqual(e.code, 'blocked_host', 'a normal answer is not blocked: ' + e.message); }
  assert.ok(asked > 0, 'it did ask');
});

test('a redirect inside the same site is allowed', async () => {
  // chess.com answers some paths with a hop to another of its own hosts; that is not an escape.
  let n = 0;
  const imp = makeNet(async url => { n++; return reply(n === 1 ? 'https://chess.com/pub/player/someone' : url, { username: 'someone', stats: {} }); });
  try { await imp.accountChesscom('someone'); } catch (e) { assert.notEqual(e.code, 'blocked_host', 'a same-site hop is not blocked: ' + e.message); }
});
