'use strict';
// The server is the only way into the library, so its guards get tested the way a caller meets
// them: over real HTTP, against a real server on a temp folder. No engine is bundled here on
// purpose - the routes that need it must say so instead of hanging.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { start } = require('../src/server/index.js');
const { mapError } = require('../src/server/http/errors.js');

const ROOT = path.join(__dirname, '..', 'app');
let srv = null,
  base = null;

test.before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-http-'));
  srv = await start({ root: ROOT, engine: path.join(os.tmpdir(), 'no-engine-here'), dataDir });
  base = `http://127.0.0.1:${srv.port}`;
});
test.after(() => {
  if (srv) srv.close();
});

const call = (p, opt = {}) =>
  fetch(base + p, {
    ...opt,
    headers: { 'x-cl-token': srv.token, 'content-type': 'application/json', ...(opt.headers || {}) }
  });
// F03: the page and its assets need the token too, so a test that asks for them presents it the way
// the app's own session does. This is not a weaker check - each of these tests is about what the
// response contains, and an unauthenticated request is refused before any of it is built.
const page = (p, opt = {}) => fetch(base + p, { ...opt, headers: { 'x-cl-token': /** @type {any} */ (srv).token, ...(opt.headers || {}) } });
const game = (id, pgn = '1. e4 e5 2. Nf3 *') => ({ id, pgn, ev: [[{ cp: 12, pv: ['e2e4'] }]], pm: [{}], w: 'A', b: 'B', S: { aw: 80, ab: 70 } });

test('a module the page asks for that is not there gets a 404, not a hung request', async () => {
  // The head used to be written before the file was read, so a missing module sent 200 and then
  // threw, leaving the socket open. A caller had to time out to find out. This fails in a few
  // milliseconds if the response is closed, and fails the test if it is not.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const r = await page('/js/does-not-exist.js', { signal: controller.signal });
    assert.equal(r.status, 404, 'a missing module is a 404');
    assert.match(await r.text(), /Not found/);
  } finally {
    clearTimeout(timer);
  }
});

test('an API call without the token is refused', async () => {
  const r = await fetch(base + '/api/store');
  assert.equal(r.status, 401);
  const wrong = await fetch(base + '/api/store', { headers: { 'x-cl-token': 'nope' } });
  assert.equal(wrong.status, 401);
});

test('a cookie that is not valid percent-encoding is refused, not answered with a 500', async () => {
  // The cookie a browser gets when it trades ?t= is percent-decoded before it is compared. A cookie
  // that is not valid percent-encoding ("%E0%A4%A") made decodeURIComponent throw, and the throw left
  // the router through its catch-all: an unauthenticated request answered 500 and the page was told
  // the server had broken. It is a request with no valid token, which is a 401.
  const r = await fetch(base + '/api/store', { headers: { cookie: 'cl_t=%E0%A4%A' } });
  assert.equal(r.status, 401, 'a malformed cookie is an unauthenticated request, not a server error');
  assert.equal((await r.json()).error, 'unauthorized');
});

test('a call from another origin is refused even with the token', async () => {
  const r = await call('/api/store', { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  const s = await call('/api/store', { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(s.status, 403);
  const ok = await call('/api/store', { headers: { origin: base, 'sec-fetch-site': 'same-origin' } });
  assert.equal(ok.status, 200, 'the app itself still gets through');
});

test('a request addressed to another host is refused', async () => {
  const code = await new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port: srv.port, path: '/api/store', headers: { host: 'evil.example', 'x-cl-token': srv.token } }, res => {
      res.resume();
      ok(res.statusCode);
    });
    r.on('error', no);
    r.end();
  });
  assert.equal(code, 403);
});

test('a game goes in, comes back whole, and leaves when deleted', async () => {
  const g = game('abc123', '1. d4 d5 2. c4 *');
  assert.equal((await call('/api/game', { method: 'PUT', body: JSON.stringify(g) })).status, 200);
  const one = await call('/api/game?id=abc123');
  assert.equal(one.status, 200);
  const back = await one.json();
  assert.equal(back.pgn, g.pgn, 'the moves came back');
  assert.deepEqual(back.ev, g.ev, 'and the evaluations');
  assert.equal((await call('/api/game?id=abc123', { method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/game?id=abc123')).status, 404, 'and it is gone');
});

// A file the system will not let go of (antivirus, the Windows indexer) used to be swallowed: the
// API answered 200, the page dropped the row, and the next start brought the game back.
test('a delete whose file cannot be removed answers 409 and keeps the game', async () => {
  assert.equal((await call('/api/game', { method: 'PUT', body: JSON.stringify(game('lock1')) })).status, 200);
  const real = fs.unlinkSync;
  /** @type {any} */ (fs).unlinkSync = p => {
    if (String(p).endsWith('lock1.enc')) {
      const e = /** @type {any} */ (new Error('busy'));
      e.code = 'EBUSY';
      throw e;
    }
    return real(p);
  };
  try {
    const r = await call('/api/game?id=lock1', { method: 'DELETE' });
    assert.equal(r.status, 409, 'not a 200 for a delete that did not happen');
    assert.deepEqual(await r.json(), { error: 'delete_failed' });
  } finally {
    /** @type {any} */ (fs).unlinkSync = real;
  }
  assert.equal((await call('/api/game?id=lock1')).status, 200, 'the game is still there');
  // The retry the user makes once the file is free has to work, and this test leaves no game behind
  // for the ones after it that count the library.
  assert.equal((await call('/api/game?id=lock1', { method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/game?id=lock1')).status, 404, 'and it is gone for good');
});

test('an id that is not an id is refused before it reaches the disk', async () => {
  for (const id of ['../../etc/passwd', 'a/b', 'ABCDEF', 'x'.repeat(40), ''])
    assert.equal((await call('/api/game?id=' + encodeURIComponent(id))).status, 400, 'id: ' + id);
});

test('bad bodies are answered, not crashed on', async () => {
  assert.equal((await call('/api/game', { method: 'PUT', body: '{oops' })).status, 400);
  const badSettings = await call('/api/settings', { method: 'PUT', body: '[]' });
  assert.equal(badSettings.status, 400);
  assert.equal((await badSettings.json()).error, 'bad_settings');
  const proto = await call('/api/settings', { method: 'PUT', body: '{"__proto__":{"x":1}}' });
  assert.equal(proto.status, 400);
  const protoGame = await call('/api/game', { method: 'PUT', body: '{"id":"p1","pgn":"1. e4 *","ev":[],"meta":{"__proto__":{"x":1}}}' });
  assert.equal(protoGame.status, 400);
});

test('an oversized body is refused with 413, not a dropped connection', async () => {
  const big = JSON.stringify({ pad: 'x'.repeat(1500000) });
  const r = await call('/api/settings', { method: 'PUT', body: big });
  assert.equal(r.status, 413);
  assert.equal((await r.json()).error, 'too_large');
});

test('a backup round-trips through export and the bulk restore', async () => {
  const many = [game('m1'), game('m2'), game('m3', '1. e4 c5 *')];
  const put = await call('/api/games', { method: 'PUT', body: JSON.stringify(many) });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).n, 3);
  const exp = await (await call('/api/export')).json();
  assert.equal(exp.games.length, 3, 'the export carries every game');
  assert.ok(
    exp.games.every(g => typeof g.pgn === 'string' && g.pgn.length),
    'with their moves, not just the index'
  );
});

// The page writes the games array to the backup file and nothing else, so it needs to know where
// the array starts inside the envelope the body carries.
test('the export says where its games array starts', async () => {
  const r = await call('/api/export');
  const start = Number(r.headers.get('x-cl-export-start'));
  const raw = await r.text();
  assert.ok(Number.isInteger(start) && start > 0, 'the header is a byte offset');
  assert.ok(raw.slice(start).startsWith('['), 'and it points at the array');
  assert.ok(raw.endsWith('}'), 'the envelope is closed after the games');
});

test('settings are saved and read back', async () => {
  assert.equal((await call('/api/settings', { method: 'PUT', body: JSON.stringify({ theme: 'dark', lang: 'ar' }) })).status, 200);
  const s = await (await call('/api/store')).json();
  assert.deepEqual(s.settings, { theme: 'dark', lang: 'ar' });
});

test('the store tells the page when it had to recover, and whether it can save', async () => {
  const s = await (await call('/api/store')).json();
  assert.equal(s.notice, null, 'a healthy library says nothing');
  assert.equal(s.writable, true);
});

test('a library that had to be rebuilt says so over the API, not with a silent empty list', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-http2-'));
  const engine = path.join(os.tmpdir(), 'no-engine-here');
  const hdr = t => ({ 'x-cl-token': t, 'content-type': 'application/json' });
  const s1 = await start({ root: ROOT, engine, dataDir: d });
  await fetch(`http://127.0.0.1:${s1.port}/api/game`, { method: 'PUT', headers: hdr(s1.token), body: JSON.stringify(game('n1')) });
  s1.close();
  fs.writeFileSync(path.join(d, 'index.enc'), '{"v":2,"games":[{"id":');
  const s2 = await start({ root: ROOT, engine, dataDir: d });
  const j = await (await fetch(`http://127.0.0.1:${s2.port}/api/store`, { headers: hdr(s2.token) })).json();
  s2.close();
  assert.deepEqual(j.notice, { code: 'index_rebuilt', n: 0 }, 'the page is told what happened');
  assert.equal(j.writable, true);
  assert.equal(j.games.length, 1, 'and the game is still listed');
});

test('the page is served with a policy that only allows its own scripts', async () => {
  const r = await page('/');
  assert.equal(r.status, 200);
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /sha256-/, 'no hash is left behind for a script that is no longer inline');
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'no inline script allowance');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const html = await r.text();
  assert.ok(!html.includes('%%TOKEN%%'), 'the token placeholder is gone');
  assert.ok(!html.includes(srv.token), 'and the token itself is in no served body');
});

test('a file outside the asset folders cannot be read', async () => {
  for (const p of ['/assets/../server.js', '/assets/../../etc/passwd', '/assets/nope.png', '/assets/logo-44.png/../x'])
    assert.equal((await page(p)).status, 404, p);
  assert.equal((await page('/assets/logo-44.png')).status, 200, 'a real asset still loads');
});

test('an unknown route is a 404, not the page', async () => {
  assert.equal((await call('/api/nope')).status, 404);
  assert.equal((await page('/nope')).status, 404);
});

test('the engine routes say the engine is missing instead of hanging', async () => {
  const info = await call('/api/info');
  assert.equal(info.status, 503);
  assert.match((await info.json()).message, /missing/i);
  const an = await call('/api/analyze', { method: 'POST', body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' }) });
  assert.equal(an.status, 503);
});

test('wipe empties the library and the games on disk', async () => {
  assert.equal((await call('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'WIPE' }) })).status, 200);
  const s = await (await call('/api/store')).json();
  assert.equal(s.games.length, 0);
  const files = fs.readdirSync(path.join(srv.store.dir, 'games')).filter(f => f.endsWith('.enc'));
  assert.equal(files.length, 0, 'no game files left behind');
});

// The dialog says every game and every analysis will be removed. A preference is neither, and
// settings.enc used to be deleted with the library: the language, the board colours and the level
// all went back to their defaults on the next start, with nothing on screen having said so.
test('a wipe keeps the preferences it never said it would remove', async () => {
  const put = await call('/api/settings', { method: 'PUT', body: JSON.stringify({ lang: 'ar', board: 'blue', vol: 0.25 }) });
  assert.equal(put.status, 200);
  assert.equal((await call('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'WIPE' }) })).status, 200);
  const s = await (await call('/api/store')).json();
  assert.equal(s.settings.lang, 'ar', 'the language survives the wipe');
  assert.equal(s.settings.board, 'blue', 'and the board colours');
  assert.equal(s.settings.vol, 0.25, 'and the volume');
  assert.ok(fs.existsSync(path.join(/** @type {any} */ (srv).store.dir, 'settings.enc')), 'the settings file is still on disk');
});

test('a backup says when a game file cannot be read instead of leaving it out quietly', async () => {
  const many = Array.from({ length: 8 }, (_, i) => game('c' + i));
  assert.equal((await call('/api/games', { method: 'PUT', body: JSON.stringify(many) })).status, 200);
  // the store keeps the last few games decrypted, so push one out of that window before breaking it
  fs.writeFileSync(path.join(srv.store.dir, 'games', 'c0.enc'), 'not a library file');
  const exp = await (await call('/api/export')).json();
  assert.equal(exp.skipped, 1, 'the unreadable game is counted');
  assert.equal(exp.games.length, 7, 'and the rest are still in the backup');
  assert.ok(!exp.games.some(g => g.id === 'c0'));
});

test('the page is told the version the app actually is', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const html = await (await page('/')).text();
  const m = /<meta name="cl-version" content="([^"]*)">/.exec(html);
  assert.ok(m, 'the version meta is in the page');
  assert.equal(m[1], pkg.version, 'and it is the packaged version, not a constant in the script');
});

test('settings with two account avatars in them still save', async () => {
  const avatar = 'data:image/png;base64,' + 'A'.repeat(120000);
  const big = { lang: 'ar', theme: 'dark', prof: { c: { name: 'a', avatar }, l: { name: 'b', avatar } }, me: { c: 'a', l: 'b' } };
  const r = await call('/api/settings', { method: 'PUT', body: JSON.stringify(big) });
  assert.equal(r.status, 200, 'a 240KB settings blob is accepted');
  const s = await (await call('/api/store')).json();
  assert.equal(s.settings.prof.c.name, 'a', 'and it comes back');
});

test('twenty saves at once all land', async () => {
  const games = Array.from({ length: 20 }, (_, i) => game('p' + i.toString(36)));
  const rs = await Promise.all(games.map(g => call('/api/game', { method: 'PUT', body: JSON.stringify(g) })));
  assert.ok(
    rs.every(r => r.status === 200),
    'every save was answered'
  );
  const s = await (await call('/api/store')).json();
  const ids = new Set(s.games.map(g => g.id));
  for (const g of games) assert.ok(ids.has(g.id), g.id + ' is in the list');
});

test('an error nobody mapped becomes a 500 with a short message, and a reply that cannot be written does not throw', () => {
  const sent = [];
  const res = {
    setHeader() {},
    writeHead(code) { this.code = code; },
    end(body) { sent.push([this.code, body]); }
  };
  mapError(res, new Error('x'.repeat(200)));
  assert.strictEqual(sent[0][0], 500, 'an unexpected failure is a server error, not a 400');
  const body = JSON.parse(sent[0][1]);
  assert.strictEqual(body.error.length, 80, 'the message is cut to 80 characters');
  assert.ok(!/\n\s+at /.test(sent[0][1]), 'no stack in the reply');
  // The socket can be gone by the time the error is mapped: writing the reply then must not throw.
  assert.doesNotThrow(() => mapError({ setHeader() {}, writeHead() { throw new Error('socket gone'); }, end() {} }, new Error('boom')));
});

// The routes the page only calls on its own screens: a game by id, a list in one write, the export,
// the wipe that has to say what it means, and the way out when the key cannot be opened here.
test('a game is read by id, and an id that could not be one is refused before the store is asked', async () => {
  const put = await call('/api/game', { method: 'PUT', body: JSON.stringify(game('route1')) });
  assert.equal(put.status, 200);
  const got = await call('/api/game?id=route1');
  assert.equal(got.status, 200);
  assert.equal((await got.json()).id, 'route1');
  assert.equal((await call('/api/game?id=not%20an%20id')).status, 400);
  assert.equal((await call('/api/game?id=missing1')).status, 404);
  assert.equal((await call('/api/game?id=route1', { method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/game?id=route1', { method: 'DELETE' })).status, 200, 'deleting what is gone is not an error');
});

test('a whole list arrives in one write', async () => {
  const r = await call('/api/games', { method: 'PUT', body: JSON.stringify([game('bulk1'), game('bulk2')]) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).n, 2);
  assert.equal((await call('/api/game?id=bulk2')).status, 200);
});

test('the export streams the library, and says where the games array starts', async () => {
  const r = await call('/api/export');
  assert.equal(r.status, 200);
  const start = Number(r.headers.get('x-cl-export-start'));
  assert.ok(start > 0, 'the page is told where the array begins: ' + start);
  const body = await r.text();
  assert.equal(body.slice(start, start + 1), '[', 'and that offset really is the array');
  const parsed = JSON.parse(body);
  assert.equal(parsed.v, 1);
  assert.ok(Array.isArray(parsed.games), 'with the games in it');
});

test('a wipe without the word is refused, and the word wipes', async () => {
  const no = await call('/api/wipe', { method: 'POST', body: JSON.stringify({}) });
  assert.equal(no.status, 400);
  assert.equal((await no.json()).error, 'confirm');
  const yes = await call('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'WIPE' }) });
  assert.equal(yes.status, 200);
  assert.equal((await call('/api/store')).status, 200, 'and the store still answers afterwards');
});

test('the set-aside route names the folder before it moves anything', async () => {
  const preview = await call('/api/library/set-aside');
  assert.equal(preview.status, 200);
  const named = await preview.json();
  assert.match(named.aside, /./, 'it names a folder');
  assert.equal(typeof named.asidePath, 'string');
});
