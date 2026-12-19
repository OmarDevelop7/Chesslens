'use strict';
// F09: the limits on the one network this app does. Three properties, each of which was false:
//  1. a body is read with a ceiling and the read stops at it, instead of downloading everything
//     and measuring it afterwards;
//  2. a redirect is checked before the next request is made, not after the response arrives;
//  3. the User-Agent names this app and its real version.
const test = require('node:test'),
  assert = require('node:assert');
const { makeNet, UA_FOR, readCapped, MAX_TEXT } = require('../src/server/net/upstream.js');

// A body that counts how much of it was read, so "stopped early" is a number and not a claim.
const streamOf = (total, chunk = 1024) => {
  let sent = 0,
    cancelled = false;
  return {
    get sent() {
      return sent;
    },
    get cancelled() {
      return cancelled;
    },
    body: {
      getReader: () => ({
        read: async () => {
          if (sent >= total) return { done: true, value: undefined };
          const n = Math.min(chunk, total - sent);
          sent += n;
          return { done: false, value: new Uint8Array(n) };
        },
        cancel: async () => {
          cancelled = true;
        }
      })
    }
  };
};

test('a body larger than the ceiling stops being read at the ceiling', async () => {
  const big = streamOf(MAX_TEXT * 4);
  await assert.rejects(readCapped(big, MAX_TEXT), e => /** @type {any} */ (e).code === 'too_large');
  assert.ok(big.sent < MAX_TEXT * 2, 'the read stopped near the ceiling, not after the whole body: ' + big.sent);
});

test('a body inside the ceiling is read whole', async () => {
  const small = streamOf(5000);
  const buf = await readCapped(small, MAX_TEXT);
  assert.equal(buf.length, 5000);
});

test('a redirect to a host that is not on the list is refused before the request to it', async () => {
  const asked = [];
  const imp = makeNet(async url => {
    asked.push(url);
    if (asked.length === 1) return { ok: false, status: 302, url, headers: new Map([['location', 'https://evil.example/take']]), body: null };
    return { ok: true, status: 200, url, headers: new Map(), text: async () => JSON.stringify({ username: 'x' }) };
  });
  await assert.rejects(imp.accountChesscom('someone'), e => /** @type {any} */ (e).code === 'blocked_host');
  // What matters is that no request was ever made to the host the redirect named. The import may
  // try its other endpoint afterwards, which is its own retry behaviour and not a redirect.
  assert.equal(asked.filter(u => u.includes('evil.example')).length, 0, 'nothing was sent to the redirect target: ' + JSON.stringify(asked));
});

test('a redirect inside the allow-list is followed by hand, once', async () => {
  const asked = [];
  const imp = makeNet(async url => {
    asked.push(url);
    if (asked.length === 1) return { ok: false, status: 302, url, headers: new Map([['location', 'https://chess.com/pub/player/someone']]), body: null };
    return { ok: true, status: 200, url, headers: new Map(), text: async () => JSON.stringify({ username: 'someone', stats: {} }) };
  });
  try {
    await imp.accountChesscom('someone');
  } catch (e) {
    assert.notEqual(/** @type {any} */ (e).code, 'blocked_host', /** @type {any} */ (e).message);
  }
  assert.ok(asked.length >= 2, 'the hop was followed: ' + JSON.stringify(asked));
});

test('the user agent names the app and the version it is', () => {
  assert.match(UA_FOR('4.2.0'), /^ChessLens\/4\.2\.0 /, 'the version is in it');
  assert.match(UA_FOR('4.2.0'), /github\.com\/OmarDevelop7\/Chesslens/, 'and where the app lives');
  assert.doesNotMatch(UA_FOR('4.2.0'), /Mozilla/, 'it does not pretend to be a browser');
});

test('the request carries that user agent', async () => {
  let seen = '';
  const imp = makeNet(async (url, opt) => {
    seen = (opt && opt.headers && opt.headers['User-Agent']) || '';
    return { ok: true, status: 200, url, headers: new Map(), text: async () => JSON.stringify({ username: 'someone', stats: {} }) };
  }, '4.2.0');
  try {
    await imp.accountChesscom('someone');
  } catch (e) {
    /* the answer shape does not matter here */
  }
  assert.match(seen, /^ChessLens\/4\.2\.0 /, 'the header the upstream sees: ' + seen);
});
