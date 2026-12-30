'use strict';
// Backup then restore, through the page's own code and a real server.
//
// The server half was covered (the route streams an array and says where it starts); what the page
// does with that answer was not: slicing the array out of the streamed envelope, deciding which
// entries are renderable, and writing them back in batches of 100. This drives the page's modules
// against a real HTTP server, then restores the file it produced into a second, empty library and
// checks the games came back whole.
// The page's store reads navigator for the first-run language. Node 22 has a global navigator,
// Node 20 - which the Windows and macOS CI runners use - does not, so the module threw on import
// there and the backup tests failed for a reason that had nothing to do with backups.
if (typeof globalThis.navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'en', languages: ['en'] }, configurable: true, writable: true });
}

const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { start } = require('../src/server/index.js');

const ROOT = path.join(__dirname, '..', 'app');
const game = (id, pgn = '1. e4 e5 *') => ({
  id, pgn, ev: [[{ cp: 12, pv: ['e2e4'] }], [{ cp: 20, pv: ['e7e5'] }], [{ cp: 18, pv: ['g1f3'] }]],
  pm: [{}], w: 'A', b: 'B', S: { aw: 80, ab: 70 },
});

const serve = async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-backup-'));
  const srv = await start({ root: ROOT, engine: path.join(os.tmpdir(), 'no-engine-here'), dataDir, protect: undefined, version: 'test', fetch: globalThis.fetch });
  return { srv, dataDir, base: `http://127.0.0.1:${srv.port}` };
};
const call = (base, token, p, opt = {}) => fetch(base + p, {
  ...opt, headers: { 'x-cl-token': token, 'content-type': 'application/json', ...(opt.headers || {}) },
});

test('a backup written by the page restores into an empty library, every game whole', async () => {
  const a = await serve(), b = await serve();
  try {
    // 250 games, so the restore crosses two batch boundaries and a partial one.
    // Two moves each, so ev holds three positions: the backup check rejects a file whose evaluations
    // do not line up with its moves, which is the point of it.
    const many = Array.from({ length: 250 }, (_, i) => game('b' + i, i % 2 ? '1. e4 e5 *' : '1. d4 d5 *'));
    assert.equal((await call(a.base, a.srv.token, '/api/games', { method: 'PUT', body: JSON.stringify(many) })).status, 200);

    // The page's own modules. api() asks for a relative URL, so fetch is pointed at the server the
    // way the browser points at its own origin.
    global.document = /** @type {any} */ ({ querySelector: sel => (String(sel).includes('cl-token') ? { content: a.srv.token } : { textContent: '', className: '', style: {}, dataset: {} }) });
    const realFetch = global.fetch;
    // The page asks for relative URLs and sends the token it was served with. This points those at
    // one server and makes sure the right token goes with them: the token itself is not what this
    // test is about, and http.test.js covers it.
    const pointAt = (s) => { /** @type {any} */ (global).fetch = (u, o) => realFetch(typeof u === 'string' && u.startsWith('/') ? s.base + u : u, { ...o, headers: { ...(o && o.headers), 'x-cl-token': s.srv.token } }); };
    pointAt(a);
    const { store } = await import('../app/js/services/library-store.js');
    const { goodGames, restoreGames, backupGameOk } = await import('../app/js/services/backup.js');
    const { DB } = await import('../app/js/state/store.js');
    /** @type {any} */ (globalThis).Chess = chessClass();   // the page reads chess.js from the global scope
    await store.load();
    assert.equal(DB.games.length, 250, 'the page sees the library');

    const out = await store.exportFile();
    const text = await out.blob.text();
    assert.ok(Array.isArray(JSON.parse(text)), 'the backup file is the games array, as an older app expects');
    assert.equal(out.n, 250, 'and it says how many it holds');
    assert.equal(out.skipped, 0);

    // One entry the app cannot render, to prove the file is checked rather than trusted.
    const arr = JSON.parse(text);
    arr.push({ id: 'broken', pgn: 'not a game', ev: [] });
    const { good, skipped } = goodGames(arr);
    assert.equal(good.length, 250, 'every real game is accepted');
    assert.equal(skipped, 1, 'and the unusable one is counted, not written');
    assert.equal(backupGameOk(arr[arr.length - 1]), false, 'for the reason the check exists');

    // Restore into the empty library, through the same call the dialog makes.
    // The second, empty library.
    pointAt(b);
    const { store: storeB } = await import('../app/js/services/library-store.js');
    const { DB: DBB } = await import('../app/js/state/store.js');
    DBB.games = [];
    const res = await restoreGames(good, storeB);
    assert.deepEqual({ saved: res.saved, failed: res.failed }, { saved: 250, failed: 0 }, 'every game was written');

    const back = await (await call(b.base, b.srv.token, '/api/store')).json();
    assert.equal(back.games.length, 250, 'and the second library holds all of them');
    const one = await (await call(b.base, b.srv.token, '/api/game?id=b137')).json();
    assert.equal(one.pgn, many[137].pgn, 'a game in the middle of the file came back with its moves');
    assert.deepEqual(one.ev, many[137].ev, 'and with its evaluations');
  } finally {
    /** @type {any} */ (global).fetch = undefined; /** @type {any} */ (global).document = undefined;
    a.srv.close(); b.srv.close();
  }
});

test('a batch the server refuses falls back to one game at a time', async () => {
  // A restore used to be one request per game, then one request for the whole file; a batch that
  // fails has to cost only the entries in it, not the rest of the file.
  const { restoreGames } = await import('../app/js/services/backup.js');
  const many = Array.from({ length: 130 }, (_, i) => game('c' + i));
  let batches = 0, singles = 0;
  const store = {
    putMany: async (list) => { batches++; if (list.length > 1) throw new Error('refused'); return list.length; },
    put: async () => { singles++; },
  };
  const res = await restoreGames(many, store);
  assert.equal(batches, 2, 'two batches of at most 100');
  assert.equal(singles, 130, 'each entry written on its own after the batch was refused');
  assert.deepEqual({ saved: res.saved, failed: res.failed }, { saved: 130, failed: 0 });
});

// A game whose analysis judged one side and not the other stores null for the side it could not
// judge. That is a real record and it has to restore; a backup with real numbers has to keep
// restoring too, which is the case every library built before this change is.
test('a backup restores a game whose accuracy is unknown on one side, and one with real numbers', async () => {
  const { backupGameOk } = await import('../app/js/services/backup.js');
  /** @type {any} */ (globalThis).Chess = chessClass();
  const half = { ...game('n1'), S: { aw: null, ab: 74, cw: {}, cb: {}, pw: [0, 0, 0], pb: [0, 0, 0] } };
  assert.equal(backupGameOk(half), true, 'a null accuracy is accepted: it means "not known", not "corrupt"');
  const real = game('n2');
  assert.equal(backupGameOk(real), true, 'and an ordinary backup with numbers still restores');
  const missing = { ...game('n3'), S: { aw: 74 } };
  assert.equal(backupGameOk(missing), false, 'a side that is missing rather than null is still refused');
});

// A batch is sized by weight, not only by count. A flat 100 games is fine for short ones and well
// over the server's body cap for long analysed ones, and the refusal cost a "Could not save" toast
// for a restore that then worked.
test('a restore batch is cut by bytes as well as by count, and a refused batch is not a failure', async () => {
  const { restoreGames } = await import('../app/js/services/backup.js');
  const long = '1. ' + 'e4 e5 '.repeat(120) + '*';
  const heavy = Array.from({ length: 7 }, (_, i) => game('h' + i, long));
  const parts = [];
  /** @type {any[]} */ const opts = [];
  const store = {
    putMany: async (list, opt) => { parts.push(list); opts.push(opt); },
    put: async () => { throw new Error('nothing should have needed a single write'); },
  };
  const budget = 1500;
  const res = await restoreGames(heavy, store, 100, budget);
  assert.equal(res.saved, 7, 'every game was written');
  assert.ok(parts.length > 1, 'the batch was split: ' + parts.length + ' requests for 7 heavy games');
  for (const part of parts) {
    const bytes = JSON.stringify(part).length;
    assert.ok(bytes <= budget, 'a request of ' + bytes + ' characters is over the ' + budget + ' budget');
    assert.ok(part.length < 100, 'and the split was by weight, not by the count');
  }
  assert.ok(opts.every(o => o && o.quiet === true), 'the batch attempt is quiet, because a refused one is retried per game');
});

test('the batch budget leaves room under the body cap the server enforces', async () => {
  const { BATCH_BYTES } = await import('../app/js/services/backup.js');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'server', 'routes', 'library.js'), 'utf8');
  const cap = Number((src.match(/MAX_GAMES_BODY\s*=\s*(\d+)/) || [])[1]);
  assert.ok(cap > 0, 'the server cap is readable');
  assert.ok(BATCH_BYTES * 3 <= cap, 'a batch is a third of the cap at most: ' + BATCH_BYTES + ' against ' + cap);
});

// The page reads chess.js from its vendor script, and so does this test.
function chessClass() {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'chess.js'), 'utf8');
  const ctx = { console, module: { exports: {} }, exports: {} };
  ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.Chess || ctx.module.exports.Chess;
}
