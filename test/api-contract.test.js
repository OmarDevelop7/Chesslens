'use strict';
// The shape of every answer the page is allowed to rely on.
//
// Phase 2 moves the server into src/server with no logic edits, so the thing that has to stay
// byte-compatible is not the code but this: the status code and the exact key set of each
// response. These tests assert the contract the renderer already consumes, so a refactor that
// renames a field or changes a status fails here instead of in the app.
//
// No engine is bundled: the routes that need one are tested for the answer they give without it.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { start } = require('../src/server/index.js');

const ROOT = path.join(__dirname, '..', 'app');
let srv = null,
  base = null;

test.before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-contract-'));
  srv = await start({ root: ROOT, engine: path.join(os.tmpdir(), 'no-engine-here'), dataDir });
  base = `http://127.0.0.1:${srv.port}`;
});
test.after(() => {
  if (srv) srv.close();
});

// F03: the page and its files need the token now, so the tests that ask for them present it.
const page = (p, opt = {}) => fetch(base + p, { ...opt, headers: { 'x-cl-token': /** @type {any} */ (srv).token, ...(opt.headers || {}) } });
const call = (p, opt = {}) =>
  fetch(base + p, {
    ...opt,
    headers: { 'x-cl-token': srv.token, 'content-type': 'application/json', ...(opt.headers || {}) }
  });
const keys = async r => Object.keys(await r.json()).sort();
const game = (id, pgn = '1. e4 e5 2. Nf3 *') => ({ id, pgn, ev: [[{ cp: 12, pv: ['e2e4'] }]], pm: [{}], w: 'A', b: 'B', S: { aw: 80, ab: 70 } });

test('GET /api/store answers the index, the settings, the notice and writability', async () => {
  const r = await call('/api/store');
  assert.equal(r.status, 200);
  assert.deepEqual(await keys(r), ['games', 'notice', 'settings', 'writable']);
});

test('PUT /api/game answers ok, and GET /api/game answers the game itself', async () => {
  const put = await call('/api/game', { method: 'PUT', body: JSON.stringify(game('c1')) });
  assert.equal(put.status, 200);
  assert.deepEqual(await put.json(), { ok: 1 });

  const got = await call('/api/game?id=c1');
  assert.equal(got.status, 200);
  const g = await got.json();
  assert.equal(g.id, 'c1');
  assert.equal(g.pgn, '1. e4 e5 2. Nf3 *');
  assert.ok(Array.isArray(g.ev), 'the evaluations travel with the game');
});

test('a game that is not there is 404 with the documented body', async () => {
  const r = await call('/api/game?id=nothere');
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'not found' });
});

test('PUT /api/games answers the count it stored', async () => {
  const r = await call('/api/games', { method: 'PUT', body: JSON.stringify([game('c2'), game('c3')]) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: 1, n: 2 });
});

test('GET /api/export answers a versioned backup with settings and whole games', async () => {
  const r = await call('/api/export');
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.deepEqual(Object.keys(b).sort(), ['at', 'games', 'settings', 'v']);
  assert.equal(b.v, 1);
  assert.ok(
    b.games.every(g => typeof g.pgn === 'string'),
    'a backup carries the games, not the index'
  );
});

test('PUT /api/settings answers ok, and refuses the shapes the store rejects', async () => {
  const ok = await call('/api/settings', { method: 'PUT', body: JSON.stringify({ lang: 'ar' }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: 1 });

  // Sent as text on purpose: an object literal with __proto__ sets the prototype instead of
  // carrying the key, so JSON.stringify would send {} and test nothing.
  const proto = await call('/api/settings', { method: 'PUT', body: '{"__proto__":{"polluted":1}}' });
  assert.equal(proto.status, 400);
  assert.deepEqual(await proto.json(), { error: 'bad_settings' });

  const arr = await call('/api/settings', { method: 'PUT', body: JSON.stringify([1, 2, 3]) });
  assert.equal(arr.status, 400);
  assert.deepEqual(await arr.json(), { error: 'bad_settings' });
});

test('a malformed body is 400 bad json, not a crash and not a 500', async () => {
  const r = await call('/api/game', { method: 'PUT', body: '{not json' });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'bad json' });
});

test('POST /api/stop answers ok even when no engine ever started', async () => {
  const r = await call('/api/stop', { method: 'POST' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: 1 });
});

test('GET /api/info says the engine failed, in the documented shape', async () => {
  const r = await call('/api/info');
  assert.equal(r.status, 503);
  const body = await r.json();
  assert.deepEqual(Object.keys(body).sort(), ['error', 'message']);
  assert.equal(body.error, 'engine_failed');
});

test('POST /api/analyze without an engine is 503 no engine, after the FEN is judged', async () => {
  const bad = await call('/api/analyze', { method: 'POST', body: JSON.stringify({ fen: 'not a fen' }) });
  assert.equal(bad.status, 503, 'the engine is booted before the FEN is read, and there is none');
  const good = await call('/api/analyze', {
    method: 'POST',
    body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 4 })
  });
  assert.equal(good.status, 503);
});

test('an import with a site or user the allow-list does not know is 400 bad_request', async () => {
  const site = await call('/api/import?site=z&user=someone');
  assert.equal(site.status, 400);
  assert.deepEqual(await site.json(), { error: 'bad_request' });
  const user = await call('/api/import?site=c&user=not%20a%20user');
  assert.equal(user.status, 400);
  assert.deepEqual(await user.json(), { error: 'bad_request' });
});

test('POST /api/wipe answers ok and leaves an empty library behind', async () => {
  // F10: the request has to say what it means, so a stray POST cannot empty the library.
  const r = await call('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'WIPE' }) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: 1 });
  const after = await (await call('/api/store')).json();
  assert.deepEqual(after.games, []);
});

test('an unknown API route is 404 JSON, and an unknown page is not the app', async () => {
  const api = await call('/api/nothing-here');
  assert.equal(api.status, 404);
  assert.deepEqual(await api.json(), { error: 'not found' });
  const nothing = await page('/nothing-here');
  assert.equal(nothing.status, 404);
  assert.notEqual(await nothing.text(), await (await page('/')).text(), 'a 404 never serves the app');
});

test('the page and its scripts keep the headers the renderer depends on', async () => {
  const root = await page('/');
  assert.equal(root.status, 200);
  const csp = root.headers.get('content-security-policy') || '';
  assert.match(csp, /default-src 'none'/);
  // 'self' is the floor. Hashes are added for whatever is still inline, and the loop below proves
  // each one is there; a branch that moves every script to a file legitimately drops the hashes.
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/, 'scripts are never allowed inline without a hash');
  assert.equal(root.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(root.headers.get('x-frame-options'), 'DENY');

  // The script list comes from the page, not from this test: where the renderer keeps its files is
  // a layout decision that changes (clui.js already moved to app/js/ once), and a contract test
  // that hardcodes the paths fails on a move that broke nothing.
  const html = await root.text();
  const external = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
  assert.ok(external.length >= 3, 'the page loads its scripts from files, not from inline text: ' + external.length);
  for (const src of external) {
    const r = await page(src);
    assert.equal(r.status, 200, src + ' is served');
    assert.match(r.headers.get('content-type') || '', /javascript/, src + ' is served as script');
  }

  // Nothing is inline any more, so the policy carries no hash. If a script ever goes back inline
  // its hash must appear here again; if one is removed, its hash must not be left behind.
  const inline = [...html.matchAll(/<script(?![^>]*\b(?:type|src)\s*=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const crypto = require('crypto');
  for (const body of inline) {
    const hash = 'sha256-' + crypto.createHash('sha256').update(body, 'utf8').digest('base64');
    assert.ok(csp.includes(hash), 'the policy carries the hash for an inline script of ' + body.length + ' bytes');
  }
  assert.equal(inline.length, 0, 'the page has no inline script');
  assert.doesNotMatch(csp, /sha256-/, 'so the policy carries no stale hash');
});
