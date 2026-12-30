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

test('an avatar that redirects off the allow-list is not read', async () => {
  // The profile points at an avatar on chesscomfiles.com; that URL answers with a hop to another
  // host. The old code followed it, because the only URL it checked was the one it started from.
  const asked = [];
  const imp = makeNet(async url => {
    asked.push(url);
    if (url.includes('/pub/player/')) return reply(url, { username: 'someone', avatar: 'https://images.chesscomfiles.com/u/x.png', stats: {} });
    if (url.includes('images.chesscomfiles.com')) return statusReply(url, 302, { location: 'https://evil.example/take.png' });
    if (url.includes('evil.example')) return { ok: true, status: 200, url, headers: new Map([['content-type', 'image/png']]), arrayBuffer: async () => new ArrayBuffer(8) };
    return reply(url, {});
  });
  const acct = await imp.accountChesscom('someone');
  assert.equal(asked.some(u => u.includes('evil.example')), false, 'the other host was never asked for anything');
  assert.equal(acct.profile.avatar, 'https://images.chesscomfiles.com/u/x.png', 'the avatar falls back to its own URL, it does not become the other host\'s bytes');
});

test('an avatar that redirects to itself is given up after a few hops, not followed for ever', async () => {
  // Every hop of this chain is allowed - the same URL, on the picture host - so checking each hop
  // does not end it. Without a ceiling the loop only stopped when the 8s abort fired, and on the old
  // tree it never even reached that: the hops are microtasks, so the timer never got to run.
  let imageAsked = 0;
  const imp = makeNet(async (url, opts) => {
    if (url.includes('/pub/player/')) return reply(url, { username: 'someone', avatar: 'https://images.chesscomfiles.com/u/loop.png', stats: {} });
    if (url.includes('images.chesscomfiles.com')) {
      imageAsked++;
      if (opts && opts.signal && opts.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      return statusReply(url, 302, { location: 'https://images.chesscomfiles.com/u/loop.png' });
    }
    return reply(url, {});
  });
  const acct = await imp.accountChesscom('someone');
  assert.ok(imageAsked > 1, 'the first hop was followed, so this is a chain and not a refusal');
  assert.ok(imageAsked <= 4, 'and it was given up after a few hops: asked ' + imageAsked + ' times');
  assert.equal(acct.profile.avatar, 'https://images.chesscomfiles.com/u/loop.png', 'the avatar falls back to its own URL');
});

test('an avatar that stays on the allow-list is followed and inlined', async () => {
  const imp = makeNet(async url => {
    if (url.includes('/pub/player/')) return reply(url, { username: 'someone', avatar: 'https://images.chesscomfiles.com/u/y.png', stats: {} });
    if (url.includes('images.chesscomfiles.com')) {
      let done = false;
      return { ok: true, status: 200, url, headers: new Map([['content-type', 'image/png']]),
        body: { getReader: () => ({ read: async () => (done ? { done: true } : ((done = true), { done: false, value: new Uint8Array([1, 2, 3]) })), cancel: async () => {} }) } };
    }
  });
  const acct = await imp.accountChesscom('someone');
  assert.match(String(acct.profile.avatar), /^data:image\/png;base64,/, 'the picture is inlined as before');
});
