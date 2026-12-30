'use strict';
// The store is the only place games live, so its round-trip is worth a real test: what goes in
// comes back, the index leaves the heavy parts out, and nothing is dropped for being old.
// The page's store reads navigator for the first-run language. Node 22 has a global navigator and
// Node 20 - which the Windows and macOS runners use - does not, so the module threw on import and
// these tests failed for a reason that had nothing to do with what they test.
if (typeof globalThis.navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'en', languages: ['en'] }, configurable: true, writable: true });
}

const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  { execFileSync } = require('child_process');
const { makeStore } = require('../src/server/index.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cl-store-'));
// The key file says how the key is stored (crypto.js), so a test that needs the bytes to build an
// old library by hand reads them out of it rather than treating the file as the key.
const keyOf = d => Buffer.from(JSON.parse(fs.readFileSync(path.join(d, 'key.bin'), 'utf8')).key, 'base64');
const game = (id, extra = {}) => ({
  id,
  pgn: '[White "a"]\n\n1. e4 *',
  ev: [[{ cp: 0, pv: [] }], [{ cp: 20, pv: ['e2e4'] }]],
  pm: [{}],
  meta: { w: 'White', b: 'Black', av: { w: 'data:image/png;base64,AAA', b: '' } },
  ...extra
});

test('a game survives a save and a reload', async () => {
  const d = dir();
  const a = makeStore(d);
  await a.putGame(game('g1'));
  const b = makeStore(d);
  assert.deepEqual(b.game('g1').pgn, game('g1').pgn);
  assert.deepEqual(b.game('g1').ev, game('g1').ev);
  assert.deepEqual(b.game('g1').meta.av, game('g1').meta.av, 'the open game keeps its avatars');
});

test('the index leaves out the body and the avatars', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('g1'));
  const g = s.index().games[0];
  assert.equal(g.pgn, undefined, 'no pgn in the index');
  assert.equal(g.ev, undefined, 'no evaluations in the index');
  assert.equal(g.meta.av, undefined, 'no avatars in the index');
  assert.equal(g.meta.w, 'White', 'the rest of the header is still there');
});

test('the library keeps every game, however many are saved', async () => {
  const d = dir();
  const s = makeStore(d);
  for (let i = 0; i < 250; i++) await s.putGame(game('g' + i));
  assert.equal(s.index().games.length, 250, 'nothing was evicted');
  assert.ok(s.game('g0'), 'the first game is still there');
  assert.ok(s.game('g249'), 'the last game is there');
});

test('saving the same id twice replaces it instead of duplicating', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('same'));
  await s.putGame(game('same', { pgn: '[White "b"]\n\n1. d4 *' }));
  assert.equal(s.index().games.length, 1);
  assert.match(s.game('same').pgn, /d4/);
});

test('settings survive a reload', async () => {
  const d = dir();
  const a = makeStore(d);
  await a.setSettings({ lang: 'ar', theme: 'dark' });
  assert.deepEqual(makeStore(d).index().settings, { lang: 'ar', theme: 'dark' });
});

test('a settings change does not rewrite the games', async () => {
  const d = dir();
  const s = makeStore(d);
  for (let i = 0; i < 40; i++) await s.putGame(game('g' + i));
  const lib = path.join(d, 'index.enc');
  const before = fs.readFileSync(lib),
    mtime = fs.statSync(lib).mtimeMs;
  await s.setSettings({ lang: 'ar', theme: 'dark', vol: 40 });
  assert.deepEqual(fs.readFileSync(lib), before, 'library.enc was not touched');
  assert.equal(fs.statSync(lib).mtimeMs, mtime, 'the games file kept its timestamp');
  assert.deepEqual(makeStore(d).index().settings, { lang: 'ar', theme: 'dark', vol: 40 }, 'the settings did survive');
});

test('a restore writes the library once, not once per game', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('old'));
  const lib = path.join(d, 'index.enc');
  // F07 moved the store's writes to fs.promises, so the count is taken at both renames: the same
  // question - how many times is the list written - asked at the seam that exists now.
  const real = { sync: fs.renameSync, async: fs.promises.rename };
  let writes = 0;
  fs.renameSync = (a, b) => {
    if (b === lib) writes++;
    return real.sync(a, b);
  };
  fs.promises.rename = async (a, b) => {
    if (b === lib) writes++;
    return real.async.call(fs.promises, a, b);
  };
  try {
    const many = Array.from({ length: 120 }, (_, i) => game('r' + i));
    assert.equal(await s.putGames(many), 120);
  } finally {
    fs.renameSync = real.sync;
    fs.promises.rename = real.async;
  }
  assert.equal(writes, 1, '120 games went in with one write');
  const back = makeStore(d);
  assert.equal(back.index().games.length, 121, 'the old game is still there and the 120 arrived');
  assert.ok(back.game('r119'));
});

test('a backup of the same ids replaces them instead of duplicating', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('x', { pgn: '[White "old"]\n\n1. e4 *' }));
  await s.putGames([game('x', { pgn: '[White "new"]\n\n1. d4 *' })]);
  assert.equal(s.index().games.length, 1);
  assert.match(s.game('x').pgn, /d4/);
});

test('a library written before the split still gives up its settings', async () => {
  const crypto = require('crypto');
  const d = dir();
  await makeStore(d).putGame(game('g1')); // creates key.bin
  fs.rmSync(path.join(d, 'index.enc'), { force: true }); // an install from before the split has neither
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  const key = keyOf(d);
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('chesslens-v1'));
  const ct = Buffer.concat([c.update(JSON.stringify({ games: [game('g1')], settings: { lang: 'ar', theme: 'light' } }), 'utf8'), c.final()]);
  fs.writeFileSync(
    path.join(d, 'library.enc'),
    JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') })
  );
  const s = makeStore(d);
  assert.deepEqual(s.index().settings, { lang: 'ar', theme: 'light' }, 'settings came out of the old single file');
  await s.setSettings({ lang: 'en' });
  assert.ok(fs.existsSync(path.join(d, 'settings.enc')), 'the first change writes the new file');
});

test('a migration that fails partway is retried on the next start, and the missing game comes back', async () => {
  const crypto = require('crypto');
  const d = dir();
  await makeStore(d).putGame(game('g1')); // creates key.bin
  fs.rmSync(path.join(d, 'index.enc'), { force: true });
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  const key = keyOf(d);
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('chesslens-v1'));
  const ct = Buffer.concat([c.update(JSON.stringify({ games: [game('g1'), game('g2')], settings: {} }), 'utf8'), c.final()]);
  fs.writeFileSync(
    path.join(d, 'library.enc'),
    JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') })
  );
  // One game cannot be written: a directory sits where its file has to go. That is the part-failed
  // migration the reviewer described, made deterministic.
  fs.mkdirSync(path.join(d, 'games', 'g2.enc'), { recursive: true });

  const first = makeStore(d);
  assert.equal(first.index().games.length, 1, 'only the game that could be written reached the list');
  assert.ok(fs.existsSync(path.join(d, 'library.enc')), 'the old file is kept while the migration is incomplete');

  fs.rmSync(path.join(d, 'games', 'g2.enc'), { recursive: true, force: true });
  const second = makeStore(d);
  assert.equal(second.index().games.length, 2, 'the next start retries and the missing game comes back');
  assert.match(second.game('g2').pgn, /e4/, 'with its moves intact');
  assert.ok(!fs.existsSync(path.join(d, 'library.enc')), 'and only then is the old file moved aside');
});

test('a game file left behind by a restore that died is added back on the next start', async () => {
  const crypto = require('crypto');
  const d = dir();
  const a = makeStore(d);
  await a.putGame(game('g1'));
  await a.putGame(game('g2'));
  // The index loses g2, the way a restore killed between the last file write and the index write
  // would leave it: the file is on disk, the list does not know it.
  const key = keyOf(d);
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('chesslens-v1'));
  const list = a.index().games.filter(g => g.id !== 'g2');
  const ct = Buffer.concat([c.update(JSON.stringify({ v: 2, games: list }), 'utf8'), c.final()]);
  fs.writeFileSync(
    path.join(d, 'index.enc'),
    JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') })
  );

  const b = makeStore(d);
  assert.deepEqual(
    b
      .index()
      .games.map(g => g.id)
      .sort(),
    ['g1', 'g2'],
    'the orphan came back into the list'
  );
  assert.match(b.game('g2').pgn, /e4/, 'and it is the whole game, not a stub');
});

test('the key is written whole or not at all, and leaves no temporary file behind', async () => {
  const d = dir();
  await makeStore(d).putGame(game('g1')); // first run mints the key
  const key = keyOf(d);
  assert.equal(key.length, 32, 'a 32-byte key');
  // POSIX modes do not exist on Windows, where the file is created in the user's own profile and
  // inherits its access control; there is nothing for the assertion to read there.
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(d, 'key.bin')).mode & 0o777, 0o600, 'and only the user can read it');
  assert.deepEqual(
    fs.readdirSync(d).filter(f => /\.tmp$/.test(f)),
    [],
    'no half-written key was left behind'
  );
});

test('deleting every game works even when the key cannot be read', async () => {
  const d = dir();
  await makeStore(d).putGame(game('g1'));
  const keyFile = path.join(d, 'key.bin');
  const original = fs.readFileSync(keyFile);
  // The key is there and cannot be used. Corrupting it says that on every platform; chmod 0o000
  // said it only on Unix, and on Windows the file stayed readable and the test failed.
  fs.writeFileSync(keyFile, 'not a key');
  const s = makeStore(d);
  assert.equal(s.writable(), false, 'the store knows it cannot save');
  await s.wipe(); // clearing the library does not need the key: it would have thrown here
  assert.deepEqual(fs.readdirSync(path.join(d, 'games')), [], 'the game files are gone');
  fs.writeFileSync(keyFile, original);
  const after = makeStore(d);
  assert.equal(after.index().games.length, 0, 'and the next start comes up empty');
  assert.equal(after.writable(), true, 'and writable again once the key can be read');
});

test('a restore the server refuses leaves the page list exactly as it was', async () => {
  // The page keeps its own copy of the library, and a restore that fails used to leave the new games
  // sitting in that copy: on screen, never saved, gone at the next start.
  global.document = /** @type {any} */ ({
    querySelector: sel => (String(sel).includes('cl-token') ? { content: 'x'.repeat(48) } : { textContent: '', className: '', style: {}, dataset: {} })
  });
  global.fetch = /** @type {any} */ (async () => ({ ok: false, status: 500, json: async () => ({ error: 'store_failed', message: 'the store refused' }) }));
  const { store } = await import('../app/js/services/library-store.js');
  const { DB } = await import('../app/js/state/store.js');
  DB.games = /** @type {any} */ ([{ id: 'keep', pgn: '1. e4 *' }]);
  await assert.rejects(store.putMany([{ id: 'never', pgn: '1. d4 *' }]));
  assert.deepEqual(
    DB.games.map(g => g.id),
    ['keep'],
    'the list is back to what was actually saved'
  );
  /** @type {any} */ (global).fetch = undefined;
  /** @type {any} */ (global).document = undefined;
});

test('each game is its own file, and the index holds no bodies', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('g1'));
  await s.putGame(game('g2'));
  const files = fs.readdirSync(path.join(d, 'games')).filter(f => f.endsWith('.enc'));
  assert.deepEqual(files.sort(), ['g1.enc', 'g2.enc'], 'one file per game');
  const raw = fs.readFileSync(path.join(d, 'index.enc'), 'utf8');
  assert.ok(raw.length < 2000, 'the index is small: ' + raw.length + ' bytes');
});

test('an old single-file library is migrated and the old file kept', async () => {
  const crypto = require('crypto');
  const d = dir();
  await makeStore(d).putGame(game('g1'));
  fs.rmSync(path.join(d, 'index.enc'), { force: true });
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  const key = keyOf(d);
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('chesslens-v1'));
  const ct = Buffer.concat([c.update(JSON.stringify({ games: [game('g1'), game('g2')], settings: {} }), 'utf8'), c.final()]);
  fs.writeFileSync(
    path.join(d, 'library.enc'),
    JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') })
  );
  const s = makeStore(d);
  assert.equal(s.index().games.length, 2, 'both games arrived');
  assert.match(s.game('g2').pgn, /e4/, 'and they still have their moves');
  assert.ok(fs.existsSync(path.join(d, 'games', 'g2.enc')), 'written in the new layout');
  assert.ok(!fs.existsSync(path.join(d, 'library.enc')), 'the old file was moved aside');
  assert.ok(
    fs.readdirSync(d).some(f => /^library\.enc\.migrated-/.test(f)),
    'and it is still there under another name'
  );
});

test('a lost index is rebuilt from the games instead of showing an empty library', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('g1'));
  await s.putGame(game('g2'));
  fs.rmSync(path.join(d, 'index.enc'), { force: true });
  fs.rmSync(path.join(d, 'index.enc.bak'), { force: true });
  const again = makeStore(d);
  assert.equal(again.index().games.length, 2, 'both games came back');
  assert.ok(/rebuilt/.test(again.error() || ''), 'and it says so: ' + again.error());
});

test('a game that carries prototype keys is refused, not stored', async () => {
  const d = dir();
  const s = makeStore(d);
  const bad = JSON.parse('{"id":"p1","pgn":"1. e4 *","ev":[],"meta":{"__proto__":{"polluted":true}}}');
  await assert.rejects(() => s.putGame(bad), /bad game/);
  await assert.rejects(() => s.putGames([bad]), /bad game/);
  assert.equal(s.index().games.length, 0, 'nothing was written');
  assert.equal({}.polluted, undefined, 'and nothing leaked onto Object.prototype');
});

test('a migration keeps every game, even one whose id this version cannot address', async () => {
  const crypto = require('crypto');
  const d = dir();
  await makeStore(d).putGame(game('g1'));
  fs.rmSync(path.join(d, 'index.enc'), { force: true });
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  const key = keyOf(d);
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('chesslens-v1'));
  const legacy = [game('ABC'), game('x.y'), game('same'), game('SAME')];
  const ct = Buffer.concat([c.update(JSON.stringify({ games: legacy, settings: { lang: 'ar' } }), 'utf8'), c.final()]);
  fs.writeFileSync(
    path.join(d, 'library.enc'),
    JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') })
  );
  const s = makeStore(d);
  assert.equal(s.index().games.length, 4, 'none of them were dropped');
  assert.match(s.error() || '', /new one/, 'and the rename is reported');
  const ids = s.index().games.map(g => g.id);
  assert.equal(new Set(ids).size, 4, 'the ids are unique: ' + ids.join(','));
  assert.ok(
    ids.every(id => /^[a-z0-9]{1,16}$/.test(id)),
    'and addressable: ' + ids.join(',')
  );
  assert.ok(s.game(ids[0]) && s.game(ids[0]).pgn, 'every one of them opens');
});

test('the settings in an old library survive the next start, not just the migration', async () => {
  const crypto = require('crypto');
  const d = dir();
  await makeStore(d).putGame(game('g1'));
  fs.rmSync(path.join(d, 'index.enc'), { force: true });
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  fs.rmSync(path.join(d, 'settings.enc'), { force: true });
  const key = keyOf(d);
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('chesslens-v1'));
  const ct = Buffer.concat([c.update(JSON.stringify({ games: [game('g1')], settings: { lang: 'ar', theme: 'dark', vol: 0.4 } }), 'utf8'), c.final()]);
  fs.writeFileSync(
    path.join(d, 'library.enc'),
    JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') })
  );
  assert.deepEqual(makeStore(d).index().settings, { lang: 'ar', theme: 'dark', vol: 0.4 }, 'first open');
  assert.deepEqual(makeStore(d).index().settings, { lang: 'ar', theme: 'dark', vol: 0.4 }, 'and the next one');
});

test('a save writes one game and the list, not the whole library', async () => {
  const d = dir();
  const s = makeStore(d);
  for (let i = 0; i < 400; i++) await s.putGame(game('g' + i));
  // count what one more save actually writes
  const real = fs.writeFileSync,
    realCopy = fs.copyFileSync;
  let bytes = 0;
  fs.writeFileSync = (f, data, o) => {
    bytes += Buffer.byteLength(data);
    return real(f, data, o);
  };
  fs.copyFileSync = (a, b) => {
    try {
      bytes += fs.statSync(a).size;
    } catch (e) {}
    return realCopy(a, b);
  };
  try {
    await s.putGame(game('last'));
  } finally {
    fs.writeFileSync = real;
    fs.copyFileSync = realCopy;
  }
  assert.ok(bytes < 200000, 'one save wrote ' + bytes + ' bytes with 400 games in the library');
  assert.equal(fs.readdirSync(path.join(d, 'games')).filter(f => f.endsWith('.enc')).length, 401, 'and every game has its own file');
});

// A Windows indexer or an antivirus can hold a game file open for a moment, and the unlink then
// fails with EPERM/EBUSY. The old order wrote the list first and swallowed that failure, so the
// page dropped the row, the app answered 200, and the next start put the game back.
test('a game whose file cannot be removed stays in the list, and the failure is reported', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('k1'));
  await s.putGame(game('k2'));
  const real = fs.unlinkSync;
  /** @type {any} */ (fs).unlinkSync = p => {
    if (String(p).endsWith('k1.enc')) {
      const e = /** @type {any} */ (new Error('busy'));
      e.code = 'EPERM';
      throw e;
    }
    return real(p);
  };
  try {
    await assert.rejects(() => s.delGame('k1'), /could not be removed/, 'the caller is told');
  } finally {
    /** @type {any} */ (fs).unlinkSync = real;
  }
  assert.deepEqual(
    s
      .index()
      .games.map(g => g.id)
      .sort(),
    ['k1', 'k2'],
    'nothing left the list'
  );
  assert.ok(fs.existsSync(path.join(d, 'games', 'k1.enc')), 'the file is still on disk');
  assert.deepEqual(
    makeStore(d)
      .index()
      .games.map(g => g.id)
      .sort(),
    ['k1', 'k2'],
    'and the next start still has both'
  );
});

test('a game that is gone from the disk can still be deleted from the list', async () => {
  // Nothing to remove is the outcome that was asked for, not a failure: a stale list entry must not
  // become undeletable.
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('k3'));
  fs.rmSync(path.join(d, 'games', 'k3.enc'));
  await s.delGame('k3');
  assert.deepEqual(s.index().games, [], 'the entry is gone');
});

// The backup is streamed, one game at a time. Collecting it first held every decrypted game plus a
// second copy of them as JSON text, which is the spike a 5,000-game library made on a weak PC: the
// library's whole size, twice, before a byte of it was sent.
//
// The threshold is a third of the library. Streaming cannot approach it - one game and whatever
// garbage has not been collected yet - and collecting them all cannot stay under it.
// The claim is that the backup streams: it walks the library a game at a time instead of
// building the whole thing in memory. Measuring the heap in this process measured the collector
// as much as the code - the CI runner reported 30MB of not-yet-collected garbage for a 66MB
// library, which streaming cannot approach and which says nothing about the export. The claim is
// decided where it can be: the export runs in a child process whose heap is smaller than half
// the library, so a backup that held the library would run out of memory.
test('a backup of a large library does not hold the library in memory', { timeout: 180000 }, async () => {
  const d = dir();
  const s = makeStore(d);
  const N = 3000,
    SIZE = 22000; // 66MB of games, the size of a real analysis
  const payload = 'x'.repeat(SIZE);
  for (let i = 0; i < N; i++) await s.putGame(game('m' + i, { pgn: payload }));
  // Half the library, and a hard timeout: a cap this far below the library is what makes the
  // measurement, and the timeout is so a child that thrashes instead of finishing fails the test
  // in a minute with its own message instead of hanging the whole leg.
  const total = N * SIZE,
    cap = Math.floor(total / 1048576 / 2);
  const lib = require.resolve('../src/server/store/library-store.js');
  const script = path.join(d, 'export-under-a-cap.js');
  fs.writeFileSync(
    script,
    'const { makeStore } = require(' +
      JSON.stringify(lib) +
      ');\n' +
      'const s = makeStore(' +
      JSON.stringify(d) +
      ', null);\n' +
      'let got = 0;\n' +
      's.exportEach(async t => { got += t.length; }).then(o => process.stdout.write(JSON.stringify({ n: o.n, skipped: o.skipped, got })));\n'
  );
  const out = execFileSync(process.execPath, ['--max-old-space-size=' + cap, script], {
    encoding: 'utf8',
    maxBuffer: 1 << 20,
    timeout: 90000,
    killSignal: 'SIGKILL'
  });
  const j = JSON.parse(out);
  assert.equal(j.n, N, 'every game is in the backup');
  assert.equal(j.skipped, 0, 'and none was left out');
  assert.ok(j.got > total, 'the games really are in the output, under a ' + cap + 'MB heap for a ' + Math.round(total / 1048576) + 'MB library');
});

// The backup file is the games array, as it has always been: an older app has to be able to restore
// it. The body carries it inside a small envelope, so the page has to hand over the array and not
// the envelope, from a body that arrives in pieces.
test('the page turns a streamed backup into a file holding the games array', async () => {
  global.document = /** @type {any} */ ({
    querySelector: sel => (String(sel).includes('cl-token') ? { content: 'x'.repeat(48) } : { textContent: '', className: '', style: {}, dataset: {} })
  });
  const games = [
    { id: 'a1', pgn: '1. e4 *' },
    { id: 'a2', pgn: '1. d4 *' }
  ];
  const body = JSON.stringify({ v: 1, at: 'now', settings: { lang: 'ar' }, games, skipped: 2 });
  const enc = new TextEncoder();
  // the offset the server sends: the envelope up to the array, so it points at the '[' itself
  const head = body.slice(0, body.indexOf('"games":') + '"games":'.length);
  // A body that arrives in small pieces, the way a socket delivers one.
  const all = enc.encode(body),
    size = 17;
  const stream = new ReadableStream({
    start(c) {
      for (let i = 0; i < all.length; i += size) c.enqueue(all.slice(i, i + size));
      c.close();
    }
  });
  /** @type {any} */ (global).fetch = async () => new Response(stream, { status: 200, headers: { 'x-cl-export-start': String(enc.encode(head).length) } });
  const { store } = await import('../app/js/services/library-store.js');
  const { DB } = await import('../app/js/state/store.js');
  DB.games = /** @type {any} */ (['a1', 'a2', 'gone1', 'gone2'].map(id => ({ id })));
  try {
    const out = await store.exportFile();
    assert.equal(await out.blob.text(), JSON.stringify(games), 'the file is the array, not the envelope around it');
    assert.equal(out.skipped, 2, 'the games the server could not read are counted');
    assert.equal(out.n, 2, 'and the toast counts the ones that are in it');
  } finally {
    /** @type {any} */ (global).fetch = undefined;
    /** @type {any} */ (global).document = undefined;
  }
});

// A delete writes the index and then removes the file, so a delete whose index write failed leaves a
// row with nothing behind it: the library shows a game that answers 404 when it is opened, and
// nothing ever repaired it.
test('a row whose game file is gone is dropped on the next start, and the drop is reported', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('p1'));
  await s.putGame(game('p2'));
  fs.rmSync(path.join(d, 'games', 'p1.enc'));
  const again = makeStore(d);
  assert.deepEqual(
    again.index().games.map(g => g.id),
    ['p2'],
    'only the game that is really there is listed'
  );
  assert.equal(again.code(), 'pruned', 'and the page is told it happened');
  assert.equal(again.count(), 1);
  assert.equal(makeStore(d).index().games.length, 1, 'the repair is written, not repeated every start');
});

// Two saves can be in the air at once: the page saves on every settings change, and a language switch
// while the volume debounce fires is enough. The write goes through the file's own temporary name, so
// an unserialised pair writes that name twice and the second rename finds nothing to move - the route
// answered 500 for a save that was perfectly valid, and the page showed "could not save settings".
test('two settings saves at the same time both land', async () => {
  const d = dir();
  const s = makeStore(d);
  const results = await Promise.allSettled([s.setSettings({ lang: 'ar', vol: 0.4 }), s.setSettings({ lang: 'en', vol: 0.6 })]);
  assert.deepEqual(
    results.map(r => r.status),
    ['fulfilled', 'fulfilled'],
    'neither save fails because the other one was writing'
  );
  assert.equal(makeStore(d).index().settings.lang, 'en', 'and the file holds the later value');
});

// A game that is not there and a game that is there and will not open used to be the same null, so
// the route answered 404 "not found" for both and the page said "could not load this game" for both.
// The file being on the disk is the difference between "remove the row" and "do not touch anything".
test('a game that will not open is not a game that is not there', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-read-'));
  const s = makeStore(d, undefined);
  await s.putGame({ id: 'ok1', pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 1, pv: [] }]], pm: [null, {}] });
  await s.putGame({ id: 'ok2', pgn: '[White "b"]\n\n1. d4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 2, pv: [] }]], pm: [null, {}] });
  assert.deepEqual(s.gameRead('ok1').g.id, 'ok1', 'a game that is there reads');

  // Not there at all.
  assert.equal(s.gameRead('nope1').code, 'missing', 'a row with no file is missing');

  // There, and damaged: the ciphertext no longer opens.
  const file = path.join(d, 'games', 'ok1.enc');
  const body = JSON.parse(fs.readFileSync(file, 'utf8'));
  body.ct = body.ct.slice(0, -8) + 'AAAAAAAA';
  fs.writeFileSync(file, JSON.stringify(body));
  const fresh = makeStore(d, undefined);
  assert.equal(fresh.gameRead('ok1').code, 'unreadable', 'a damaged file is not a missing game');
  assert.equal(fresh.gameRead('ok1').g, undefined, 'and no game comes back for it');

  // There, opens, and holds a different game: one file copied over another's name.
  const g2 = fs.readFileSync(path.join(d, 'games', 'ok2.enc'), 'utf8');
  fs.writeFileSync(path.join(d, 'games', 'ok1.enc'), g2);
  const third = makeStore(d, undefined);
  assert.equal(third.gameRead('ok1').code, 'mismatched', 'a copied file is not a missing game either');
  // The list still carries the row: a file that will not open is not a row to prune.
  assert.equal(third.index().games.some(g => g.id === 'ok1'), true, 'and the row is still in the list');
});
