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

// The answers a host gives that are not a picture of a player: not found, forbidden, a hop that
// never lands, and a body that is not JSON. Each one has a code the page turns into a sentence.
const statusReply = (url, status, headers = {}) => ({ ok: false, status, url, headers: new Map(Object.entries(headers)), text: async () => '', json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) });

test('a player that does not exist answers not_found, and is not retried', async () => {
  let n = 0;
  const imp = makeNet(async url => {
    n++;
    return statusReply(url, 404);
  });
  await assert.rejects(imp.accountChesscom('nobody'), e => /** @type {any} */ (e).code === 'not_found');
  assert.ok(n >= 1 && n <= 2, 'a 404 is an answer, not a reason to keep asking: ' + n);
});

test('a host that refuses the client answers blocked, and is not retried', async () => {
  let n = 0;
  const imp = makeNet(async url => {
    n++;
    return statusReply(url, 403);
  });
  await assert.rejects(imp.accountChesscom('someone'), e => /** @type {any} */ (e).code === 'blocked');
  assert.ok(n >= 1 && n <= 2, 'a refusal is not retried: ' + n);
});

test('a hop that never lands is refused instead of followed for ever', async () => {
  const imp = makeNet(async url => statusReply(url, 302, { location: url }));
  await assert.rejects(imp.accountChesscom('someone'), e => /** @type {any} */ (e).code === 'upstream');
});
