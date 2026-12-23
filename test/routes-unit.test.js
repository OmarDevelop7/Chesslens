'use strict';
// The two route modules that only ever run behind a request: importing and analyzing. Each is a
// plain function of (ctx, req, res, url), so the branches a real machine cannot be made to take -
// a host that answers 429, an engine that is not there, a body that is not a position - are taken
// here with a stand-in context, and the status the page would receive is the assertion.
const test = require('node:test'),
  assert = require('node:assert');
const { Readable } = require('stream');
const importing = require('../src/server/routes/import.js');
const analyze = require('../src/server/routes/analyze.js');

const res = () => {
  const out = { code: 0, body: null, headers: {} };
  out.writeHead = (c, h) => {
    out.code = c;
    Object.assign(out.headers, h || {});
  };
  out.setHeader = (k, v) => {
    out.headers[k] = v;
  };
  out.end = b => {
    out.body = b ? JSON.parse(b) : null;
  };
  return out;
};
const req = (method, body) => {
  const r = /** @type {any} */ (Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]));
  r.method = method;
  return r;
};
const url = p => new URL('http://127.0.0.1' + p);

test('an import for a host that is not on the list is refused before any request is made', async () => {
  const r = res();
  const handled = await importing({ imp: {} }, req('GET'), r, url('/api/import?site=x&user=someone'));
  assert.equal(handled, true);
  assert.equal(r.code, 400);
  assert.equal(/** @type {any} */ (r.body).error, 'bad_request');
});

test('a username that could not be a handle is refused, not sent upstream', async () => {
  const r = res();
  await importing({ imp: {} }, req('GET'), r, url('/api/import?site=c&user=' + encodeURIComponent('not a name')));
  assert.equal(r.code, 400);
});

test('the account card is answered for either site', async () => {
  const imp = {
    accountChesscom: async u => ({ name: 'C-' + u, avatar: '' }),
    accountLichess: async u => ({ username: 'L-' + u, avatar: '' })
  };
  for (const [site, want] of [
    ['c', 'C-omar'],
    ['l', 'L-omar']
  ]) {
    const r = res();
    const handled = await importing({ imp }, req('GET'), r, url('/api/account?site=' + site + '&user=omar'));
    assert.equal(handled, true);
    assert.equal(r.code, 200);
    assert.equal(/** @type {any} */ (r.body).name || /** @type {any} */ (r.body).username, want);
  }
});

test('an import answers with the games, and a failure answers with the status that failure deserves', async () => {
  const ok = res();
  await importing(
    { imp: { importChesscom: async () => ({ games: [{ id: 'a' }], more: false }), importLichess: async () => ({ games: [] }) } },
    req('GET'),
    ok,
    url('/api/import?site=c&user=omar&page=0')
  );
  assert.equal(ok.code, 200);
  assert.equal(/** @type {any} */ (ok.body).games.length, 1);

  for (const [code, status] of [
    ['rate_limited', 429],
    ['not_found', 404],
    ['network', 502],
    ['something_else', 502]
  ]) {
    const r = res();
    const notes = [];
    const err = /** @type {any} */ (new Error('upstream said no'));
    err.code = code;
    await importing(
      { imp: { importChesscom: async () => { throw err; } }, log: { note: n => notes.push(n) } },
      req('GET'),
      r,
      url('/api/import?site=c&user=omar')
    );
    assert.equal(r.code, status, 'a ' + code + ' import answers ' + status);
    assert.equal(/** @type {any} */ (r.body).error, code);
    assert.equal(notes.length, 1, 'and it is written down for the person reporting it');
    assert.match(notes[0], /import c code=/);
  }
});

test('the reachability check answers for both hosts even when one of them throws', async () => {
  const notes = [];
  const r = res();
  const imp = {
    accountChesscom: async () => ({ name: 'hikaru' }),
    accountLichess: async () => {
      const e = /** @type {any} */ (new Error('blocked by the network'));
      e.code = 'blocked';
      throw e;
    }
  };
  const handled = await importing({ imp, log: { note: n => notes.push(n) } }, req('GET'), r, url('/api/netcheck'));
  assert.equal(handled, true);
  assert.equal(r.code, 200);
  assert.deepEqual(/** @type {any} */ (r.body).chesscom, { ok: true, name: 'hikaru' });
  assert.equal(/** @type {any} */ (r.body).lichess.ok, false);
  assert.equal(/** @type {any} */ (r.body).lichess.code, 'blocked');
  assert.equal(notes.length, 1);
});

test('the analyze route says so when there is no engine, instead of hanging', async () => {
  const r = res();
  const handled = await analyze({ bootEngine: async () => {}, engine: () => null }, req('POST', {}), r, url('/api/analyze'));
  assert.equal(handled, true);
  assert.equal(r.code, 503);
  assert.equal(/** @type {any} */ (r.body).error, 'no engine');
});

test('a body that is not a position is refused before the engine sees it', async () => {
  const eng = { analyze: async () => ({ cp: 0 }) };
  const r = res();
  await analyze({ bootEngine: async () => {}, engine: () => eng }, req('POST', { fen: 'not a fen' }), r, url('/api/analyze'));
  assert.equal(r.code, 400);
  assert.equal(/** @type {any} */ (r.body).error, 'bad fen');
});

test('the depth is clamped to the engine profile, and searchmoves arrives as a UCI string', async () => {
  const seen = [];
  const eng = {
    depthCap: () => 12,
    analyze: async (fen, depth, movetime, sm) => {
      seen.push({ fen, depth, movetime, sm });
      return { cp: 5 };
    }
  };
  const r = res();
  await analyze(
    { bootEngine: async () => {}, engine: () => eng },
    req('POST', { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 99, movetime: 999999, searchmoves: 'e2e4 e7e5 nonsense' }),
    r,
    url('/api/analyze')
  );
  assert.equal(r.code, 200);
  assert.equal(seen[0].depth, 12, 'the profile ceiling wins over the request');
  assert.equal(seen[0].movetime, 15000, 'and so does the movetime ceiling');
  assert.deepEqual(seen[0].sm, ['e2e4', 'e7e5'], 'only real moves survive');
});

test('an aborted search answers 409, any other engine failure 500', async () => {
  for (const [code, status] of [
    ['aborted', 409],
    ['crash', 500]
  ]) {
    const r = res();
    const eng = {
      analyze: async () => {
        const e = /** @type {any} */ (new Error('x'));
        e.code = code;
        throw e;
      }
    };
    await analyze(
      { bootEngine: async () => {}, engine: () => eng },
      req('POST', { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' }),
      r,
      url('/api/analyze')
    );
    assert.equal(r.code, status);
  }
});

test('stop reaches the engine, and answers even when there is none', async () => {
  let stopped = 0;
  const r1 = res();
  await analyze({ engine: () => ({ stop: async () => stopped++ }) }, req('POST'), r1, url('/api/stop'));
  assert.equal(stopped, 1);
  assert.equal(r1.code, 200);
  const r2 = res();
  await analyze({ engine: () => null }, req('POST'), r2, url('/api/stop'));
  assert.equal(r2.code, 200);
});

test('a path that is not one of these routes is left for the next one', async () => {
  assert.equal(await analyze({}, req('GET'), res(), url('/api/games')), false);
  assert.equal(await importing({}, req('POST'), res(), url('/api/import?site=c&user=omar')), false);
});
