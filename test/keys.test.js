'use strict';
// The key file, and what happens when a library moves between machines.
//
// The store seals every file with AES-256-GCM either way. What changes with the machine is how the
// 32-byte key itself is kept: in the OS credential store, or as a file on the disk. The file now
// records which, so it can be read back the same way; before it did not, and a folder that moved to
// a machine with a different answer was refused with no way out but deleting it.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  crypto = require('crypto');
const { loadKey, readKeyFile, keyProtection, resolveKey, open, seal, aadV2, AAD_WRITE } = require('../src/server/store/crypto.js');
const { makeStore } = require('../src/server/index.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cl-keys-'));
const keyFileIn = d => path.join(d, 'key.bin');
const key = d => {
  const s = makeStore(d);
  s.index();
  return fs.readFileSync(keyFileIn(d));
}; // makes the store mint one

// A stand-in for Electron's safeStorage: "encryption" here is a reversible XOR plus a marker byte,
// which is all the store needs to see - it hands bytes over and gets bytes back.
const osStore = () => ({
  enc: b => Buffer.concat([Buffer.from('OS:'), Buffer.from(b.map(x => x ^ 0x5a))]),
  dec: b => {
    if (String(b.slice(0, 3)) !== 'OS:') throw new Error('not from this credential store');
    return Buffer.from(b.slice(3).map(x => x ^ 0x5a));
  }
});

test('a key minted on a machine with a credential store says so, and reads back on it', async () => {
  const d = dir();
  const p = osStore();
  const minted = loadKey(keyFileIn(d), p);
  const j = JSON.parse(fs.readFileSync(keyFileIn(d), 'utf8'));
  assert.deepEqual({ v: j.v, form: j.form }, { v: 2, form: 'os' }, 'the file says the OS holds it');
  assert.equal(j.key.includes(minted.toString('base64')), false, 'the key is not in the file in the clear');
  assert.deepEqual(loadKey(keyFileIn(d), p), minted, 'and the same machine gets it back');
});

test('a key minted without a credential store says so, and reads back with or without one', async () => {
  const d = dir();
  const minted = loadKey(keyFileIn(d), undefined);
  const j = JSON.parse(fs.readFileSync(keyFileIn(d), 'utf8'));
  assert.deepEqual({ v: j.v, form: j.form }, { v: 2, form: 'raw' });
  assert.deepEqual(loadKey(keyFileIn(d), undefined), minted, 'reads back where it was made');
  // The keyring turned up later. The key is the same key - the games are not touched - but the file
  // is rewritten so the key stops sitting on the disk in the clear. This used to be left alone on
  // the argument that the store under it can change again; the file now records which store holds
  // it, so sealing it is safe to do and safe to undo by moving the folder back to a machine with no
  // store, which is the case the marker was added for.
  assert.deepEqual(loadKey(keyFileIn(d), osStore()), minted, 'and reads back where a store exists now');
  const after = JSON.parse(fs.readFileSync(keyFileIn(d), 'utf8'));
  assert.deepEqual({ v: after.v, form: after.form }, { v: 2, form: 'os' }, 'and the file now says the OS holds it');
  assert.equal(after.key.includes(minted.toString('base64')), false, 'the key is no longer in the file in the clear');
});

test('a raw library is sealed in place when a credential store turns up, and its games still open', async () => {
  const d = dir();
  const plain = makeStore(d, undefined);
  await plain.putGame({ id: 'g1', pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 12, pv: [] }]], pm: [null, {}] });
  const rawBefore = fs.readFileSync(keyFileIn(d));
  assert.equal(JSON.parse(rawBefore.toString()).form, 'raw', 'the library starts with its key on the disk');

  // The keyring starts, or the folder arrives on a machine that has one: the same store, opened with
  // a credential store available.
  const p = osStore();
  const sealed = makeStore(d, p);
  assert.deepEqual(sealed.index().games.map(g => g.id), ['g1'], 'the library still opens');
  assert.equal(sealed.writable(), true);
  assert.deepEqual(sealed.game('g1').ev.length, 2, 'and the game inside it is readable');

  const j = JSON.parse(fs.readFileSync(keyFileIn(d), 'utf8'));
  assert.deepEqual({ v: j.v, form: j.form }, { v: 2, form: 'os' }, 'the file now says the OS holds the key');
  assert.notDeepEqual(fs.readFileSync(keyFileIn(d)), rawBefore, 'the file on disk changed');
  assert.ok(!fs.existsSync(keyFileIn(d) + '.tmp'), 'and no temporary file was left beside it');
  // The same key: a second open on this machine reads the library exactly as before.
  assert.deepEqual(loadKey(keyFileIn(d), p), loadKey(keyFileIn(d), p), 'the key did not change');
  assert.deepEqual(makeStore(d, p).index().games.map(g => g.id), ['g1'], 'and the library still opens through it');
  // The trade the sealing makes, stated where it can be seen: a sealed key needs the store that
  // sealed it. A machine with none is told so and offered the set-aside, the same as a library made
  // on a machine with a keyring has always been.
  assert.throws(
    () => loadKey(keyFileIn(d), undefined),
    e => /** @type {any} */ (e).code === 'key_os_locked',
    'and a machine with no credential store can no longer open it'
  );
});

test('a credential store that cannot seal leaves a raw library exactly as it was', async () => {
  const d = dir();
  const plain = makeStore(d, undefined);
  await plain.putGame({ id: 'g2', pgn: '[White "b"]\n\n1. d4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 5, pv: [] }]], pm: [null, {}] });
  const before = fs.readFileSync(keyFileIn(d));
  const broken = {
    enc: () => {
      throw new Error('no keyring here');
    },
    dec: () => {
      throw new Error('nothing to open');
    }
  };
  const s = makeStore(d, broken);
  assert.deepEqual(s.index().games.map(g => g.id), ['g2'], 'the library still opens');
  assert.deepEqual(fs.readFileSync(keyFileIn(d)), before, 'and the key file is byte for byte what it was');
  assert.ok(!fs.existsSync(keyFileIn(d) + '.tmp'), 'with nothing left beside it');
  // A store that seals but cannot open its own blob again is refused too: writing that blob would
  // lock the library on the next launch.
  const oneWay = { enc: b => Buffer.concat([Buffer.from('OS:'), b]), dec: () => Buffer.from('wrong length') };
  const t = makeStore(d, oneWay);
  assert.deepEqual(t.index().games.map(g => g.id), ['g2'], 'the library opens through the raw key');
  assert.deepEqual(fs.readFileSync(keyFileIn(d)), before, 'and the file is still untouched');
});

test('a key held by another machine says which, instead of "not a valid key"', () => {
  const d = dir();
  loadKey(keyFileIn(d), osStore());
  assert.throws(
    () => loadKey(keyFileIn(d), undefined),
    e => /** @type {any} */ (e).code === 'key_os_locked',
    'no credential store here'
  );
  const other = {
    enc: b => b,
    dec: () => {
      throw new Error('a different keychain');
    }
  };
  assert.throws(
    () => loadKey(keyFileIn(d), other),
    e => /** @type {any} */ (e).code === 'key_os_locked',
    'a credential store that cannot open it'
  );
});

test('a key file from before the marker is read whichever way it was written', async () => {
  // The bare key, and a machine that now offers a credential store: it used to be handed to the
  // store, refused, and reported as an unreadable key.
  const d1 = dir();
  const raw = crypto.randomBytes(32);
  fs.writeFileSync(keyFileIn(d1), raw);
  assert.deepEqual(loadKey(keyFileIn(d1), osStore()), raw, 'the bare key opens');
  assert.deepEqual(loadKey(keyFileIn(d1), undefined), raw, 'and still opens with no store');

  // The OS blob from before the marker, on the machine that made it.
  const d2 = dir();
  const p = osStore(),
    real = crypto.randomBytes(32);
  fs.writeFileSync(keyFileIn(d2), p.enc(real));
  assert.deepEqual(loadKey(keyFileIn(d2), p), real, 'the old OS-protected key opens where it was made');
  // and on a machine with no credential store it can only say it cannot: nothing in the old file
  // says what it is. The page offers the way forward for both.
  assert.throws(
    () => loadKey(keyFileIn(d2), undefined),
    e => /** @type {any} */ (e).code === 'key_unreadable'
  );
});

test('a file that is neither shape is still refused, and says why', async () => {
  const d = dir();
  fs.writeFileSync(keyFileIn(d), Buffer.from('hello'));
  assert.throws(
    () => loadKey(keyFileIn(d), undefined),
    e => /** @type {any} */ (e).code === 'key_unreadable'
  );
  assert.equal(readKeyFile(Buffer.from('{"v":2,"form":"os"}')), null, 'a marked file with no key is not a key file');
});

test('the folder a set-aside is announced in is the folder it uses', async () => {
  const d = dir();
  const s = makeStore(d, osStore());
  await s.putGame({ id: 'y1', pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }]], pm: [{}] });
  const locked = makeStore(d, undefined);
  const shown = locked.previewAside();
  assert.equal(path.dirname(shown), d, 'the folder is beside the library it takes');
  assert.equal(locked.previewAside(), shown, 'asking twice does not rename the folder');
  assert.ok(!fs.existsSync(shown), 'asking does not move anything');
  assert.equal(await locked.setAside(), shown, 'the click uses the folder that was shown');
  assert.ok(fs.existsSync(path.join(shown, 'key.bin')), 'and the old key is in it');
  assert.ok(fs.existsSync(path.join(shown, 'games', 'y1.enc')), 'and so is the game');
  assert.notEqual(locked.previewAside(), shown, 'a later set-aside is offered a new folder');
});

test('a packaged store that sets its library aside gives the new one a key of its own', async () => {
  // The packaged app resolves the key before the store exists and hands it in (src/main/server-host.js).
  // A set-aside then has to forget that handed-in key, or the store keeps sealing the new library with
  // the key it just moved into the folder beside it: the games look fine until the next launch, which
  // finds no key.bin, mints a fresh one, and cannot open a single one of them.
  const d = dir();
  const seeded = makeStore(d);
  await seeded.putGame({ id: 'z1', pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }]], pm: [{}] });
  const resolved = await resolveKey(keyFileIn(d), null);
  const packaged = makeStore(d, undefined, resolved);
  const to = await packaged.setAside();
  assert.ok(fs.existsSync(path.join(to, 'key.bin')), 'the old key is in the folder beside the library');
  assert.ok(fs.existsSync(keyFileIn(d)), 'the new library has a key file of its own');
  assert.notDeepEqual(fs.readFileSync(keyFileIn(d)), fs.readFileSync(path.join(to, 'key.bin')), 'and it is not the old key');
  await packaged.putGame({ id: 'n1', pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }]], pm: [{}] });
  // The next launch: the key is resolved from the folder the way the app resolves it, and the game
  // that was saved after the set-aside has to open with it.
  const reopened = makeStore(d, undefined, await resolveKey(keyFileIn(d), null));
  const g = reopened.game('n1');
  assert.ok(g && g.id === 'n1', 'the game saved after the set-aside still opens after a restart');
});

test('setting a locked library aside keeps it and starts an empty one', async () => {
  const d = dir();
  const s = makeStore(d, osStore());
  await s.putGame({ id: 'x1', pgn: '[White "a"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 10, pv: [] }]], pm: [{}] });
  // The same folder opened on a machine with no credential store: read-only, and nothing can be saved.
  const locked = makeStore(d, undefined);
  assert.equal(locked.writable(), false);
  assert.equal(locked.code(), 'key_os_locked', 'the page is told which dead end this is');
  const to = await locked.setAside();
  assert.ok(fs.existsSync(path.join(to, 'key.bin')), 'the old key is in the folder beside the library');
  assert.ok(fs.existsSync(path.join(to, 'games', 'x1.enc')), 'and so is the game');
  assert.equal(locked.writable(), true, 'the store is usable again');
  const fresh = makeStore(d, undefined);
  assert.deepEqual(fresh.index().games, [], 'the new library starts empty');
  assert.equal(fresh.writable(), true);
  assert.notDeepEqual(fs.readFileSync(path.join(d, 'key.bin')), fs.readFileSync(path.join(to, 'key.bin')), 'with a new key');
});

// ---- the key's life around a set-aside -------------------------------------------------------
// A set-aside moves the key, the list and the games into a folder beside the library and starts an
// empty one. Three things have to stay true through that, and one thing has to stay true when it is
// interrupted: the old library still opens, the new one has a key of its own, putting the old one
// back brings its key back with it, and a crash in the middle never leaves the app looking at an
// empty library while the games are still on the disk.

const GAME_A = { id: 'a1', pgn: '[White "a"]\n\n1. e4 e5 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 10, pv: [] }], [{ cp: 5, pv: [] }]], pm: [{}] };
const GAME_B = { id: 'b1', pgn: '[White "b"]\n\n1. d4 d5 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 8, pv: [] }], [{ cp: 4, pv: [] }]], pm: [{}] };

// A library with one game in it, and the key the packaged app would hand the store.
async function libraryWithOneGame() {
  const d = dir();
  const seeded = makeStore(d);
  await seeded.putGame(GAME_A);
  return { d, resolvedKey: await resolveKey(keyFileIn(d), null) };
}

test('the library that was set aside still opens from the folder it was moved into', async () => {
  const { d, resolvedKey } = await libraryWithOneGame();
  const packaged = makeStore(d, undefined, resolvedKey);
  const to = await packaged.setAside();
  assert.ok(fs.existsSync(path.join(to, 'key.bin')), 'the key went with the library');
  assert.ok(fs.existsSync(path.join(to, 'games', 'a1.enc')), 'and so did the game');
  // The old library is a library of its own now: same folder layout, its own key beside it.
  const oldKey = await resolveKey(path.join(to, 'key.bin'), null);
  const old = makeStore(to, undefined, oldKey);
  const g = old.game('a1');
  assert.ok(g && g.id === 'a1', 'the game that was set aside still opens');
  assert.equal(old.index().games.length, 1, 'and it is still in the old library\'s list');
});

test('the library started after a set-aside has a key of its own, in every sense', async () => {
  const { d, resolvedKey } = await libraryWithOneGame();
  const packaged = makeStore(d, undefined, resolvedKey);
  const to = await packaged.setAside();
  const oldKey = await resolveKey(path.join(to, 'key.bin'), null);
  await packaged.putGame(GAME_B);
  // The key the next launch resolves for the new library is not the old one.
  const newKey = await resolveKey(keyFileIn(d), null);
  assert.notDeepEqual(newKey, oldKey, 'a new library gets a new key');
  // The new key opens the game saved after the set-aside ...
  const saved = fs.readFileSync(path.join(d, 'games', 'b1.enc'), 'utf8');
  assert.equal(open(newKey, saved, [aadV2('game', 'b1'), AAD_WRITE]).id, 'b1');
  // ... and the old key does not, in any of the shapes this app has written.
  assert.throws(() => open(oldKey, saved, [aadV2('game', 'b1'), AAD_WRITE]), 'the old key cannot read the new library');
  assert.throws(() => open(oldKey, saved, [AAD_WRITE]), 'nor under the constant this build still writes');
});

test('putting the old library back brings its own key back with it', async () => {
  const { d, resolvedKey } = await libraryWithOneGame();
  const packaged = makeStore(d, undefined, resolvedKey);
  const to = await packaged.setAside();
  const oldKey = await resolveKey(path.join(to, 'key.bin'), null);
  await packaged.putGame(GAME_B); // the new library has something in it, as it would after a day's use
  // Restoring is the move back: the folder's files replace the new library's.
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  for (const f of fs.readdirSync(to)) fs.renameSync(path.join(to, f), path.join(d, f));
  const restored = await resolveKey(keyFileIn(d), null);
  assert.deepEqual(restored, oldKey, 'the restored library is opened by the key it was sealed with');
  const old = makeStore(d, undefined, restored);
  const g = old.game('a1');
  assert.ok(g && g.id === 'a1', 'and its games open again');
  assert.equal(old.index().games.length, 1, 'its list is the one it had, not the new library\'s');
});

test('a set-aside that is interrupted never leaves an empty library over games that are still there', async () => {
  const { d, resolvedKey } = await libraryWithOneGame();
  const packaged = makeStore(d, undefined, resolvedKey);
  const to = packaged.previewAside();
  // A crash after the first rename: the key is in the folder, the list and the games are still here.
  fs.mkdirSync(to, { recursive: true });
  fs.renameSync(keyFileIn(d), path.join(to, 'key.bin'));
  assert.ok(fs.existsSync(path.join(d, 'games', 'a1.enc')), 'the games are still in the library folder');
  // The next launch, exactly as src/main/server-host.js starts one.
  const nextKey = await resolveKey(keyFileIn(d), null);
  const next = makeStore(d, undefined, nextKey);
  const games = next.index().games;
  const readable = games.length === 1 && !!next.game('a1');
  const saysWhy = !readable && !!next.code();
  assert.ok(readable || saysWhy, 'either the library opens, or the app says what is wrong with it');
  if (!readable) {
    assert.equal(next.writable(), false, 'and it does not write over a library it cannot read');
    assert.ok(/key|lock/i.test(String(next.code())), 'the reason names the key, not a corrupt list: ' + next.code());
  }
});

test('every seal uses a fresh random IV, and every open checks the tag', () => {
  // Read off the code, and held here so it stays true: seal() calls crypto.randomBytes(12) for each
  // file it writes, and open() sets the tag before final(), which is what refuses a changed byte.
  const k = crypto.randomBytes(32);
  const a = JSON.parse(seal(k, { x: 1 }));
  const b = JSON.parse(seal(k, { x: 1 }));
  assert.equal(Buffer.from(a.iv, 'base64').length, 12, 'a 96-bit IV');
  assert.notEqual(a.iv, b.iv, 'a fresh IV for every seal, even of the same plaintext');
  assert.notEqual(a.ct, b.ct, 'so the same file sealed twice is two different ciphertexts');
  const flip = (b64) => {
    const buf = Buffer.from(b64, 'base64');
    buf[0] ^= 1;
    return buf.toString('base64');
  };
  assert.throws(() => open(k, JSON.stringify({ ...a, ct: flip(a.ct) }), [AAD_WRITE]), 'a changed ciphertext is refused');
  assert.throws(() => open(k, JSON.stringify({ ...a, tag: flip(a.tag) }), [AAD_WRITE]), 'a changed tag is refused');
  assert.throws(() => open(k, JSON.stringify(a), [Buffer.from('chesslens-v2|game|another')]), 'the tag covers the file it was written for');
  assert.deepEqual(open(k, JSON.stringify(a), [AAD_WRITE]), { x: 1 }, 'and the untouched file opens');
});

// ---- the migration, on the terms the security review set ----
// It is one write of a few hundred bytes that decides whether a library's key sits on the disk in
// the clear. These hold the conditions it has to meet: atomic, recoverable, honest about what
// happened, and never a reason to refuse a key that still works.

test('the temporary file is beside the key, and the old key is never removed first', async () => {
  const d = dir();
  makeStore(d, undefined).index();
  const keyPath = keyFileIn(d);
  const seen = [];
  const realOpen = fs.openSync,
    realRename = fs.renameSync,
    realUnlink = fs.unlinkSync;
  // Only the opens that write are interesting: reading the key file is not a write to it, and the
  // assertion below is about which file is written and where.
  fs.openSync = function (p, flags, ...rest) {
    if (String(flags).includes('w')) seen.push(['open-w', p]);
    return realOpen.call(fs, p, flags, ...rest);
  };
  fs.renameSync = function (from, to) {
    seen.push(['rename', from, to]);
    return realRename.call(fs, from, to);
  };
  fs.unlinkSync = function (p) {
    seen.push(['unlink', p]);
    return realUnlink.call(fs, p);
  };
  try {
    loadKey(keyPath, osStore());
  } finally {
    fs.openSync = realOpen;
    fs.renameSync = realRename;
    fs.unlinkSync = realUnlink;
  }
  const opened = seen.filter(x => x[0] === 'open-w').map(x => x[1]);
  assert.deepEqual(opened, [keyPath + '.tmp'], 'the only file written is the temporary one, and it is the key file\'s own name plus .tmp');
  assert.equal(path.dirname(opened[0]), path.dirname(keyPath), 'in the same folder, so the rename is a real replace');
  const renamed = seen.filter(x => x[0] === 'rename');
  assert.deepEqual(renamed, [['rename', keyPath + '.tmp', keyPath]], 'and the only step that touches the key file is the rename over it');
  assert.equal(seen.filter(x => x[0] === 'unlink' && x[1] === keyPath).length, 0, 'the old key file is never removed');
});

test('a migration that dies before the rename leaves a library that opens', async () => {
  const d = dir();
  const s = makeStore(d, undefined);
  await s.putGame({ id: 'i1', pgn: '[White "c"]\n\n1. c4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 7, pv: [] }]], pm: [null, {}] });
  const before = fs.readFileSync(keyFileIn(d));
  // The exact state a kill between the write and the rename leaves: a temporary file that is a
  // valid sealed body, and the real key file still raw.
  fs.writeFileSync(keyFileIn(d) + '.tmp', JSON.stringify({ v: 2, form: 'os', key: Buffer.from('half a migration').toString('base64') }));
  const after = makeStore(d, osStore());
  assert.deepEqual(after.index().games.map(g => g.id), ['i1'], 'the next launch opens the library');
  assert.deepEqual(after.game('i1').ev.length, 2, 'with the game inside it readable');
  assert.ok(!fs.existsSync(keyFileIn(d) + '.tmp'), 'and the leftover temporary file is gone');
  assert.notDeepEqual(fs.readFileSync(keyFileIn(d)), before, 'the key it migrated from is now sealed');
});

test('a failed rename keeps the old key file and the library open, and says which failure it was', async () => {
  const d = dir();
  const s = makeStore(d, undefined);
  await s.putGame({ id: 'r1', pgn: '[White "d"]\n\n1. Nf3 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 3, pv: [] }]], pm: [null, {}] });
  const before = fs.readFileSync(keyFileIn(d));
  const realRename = fs.renameSync;
  fs.renameSync = () => {
    throw Object.assign(new Error('EXDEV: cross-device link'), { code: 'EXDEV' });
  };
  let got;
  try {
    got = loadKey(keyFileIn(d), osStore());
  } finally {
    fs.renameSync = realRename;
  }
  assert.equal(got.length, 32, 'the key still comes back');
  assert.deepEqual(fs.readFileSync(keyFileIn(d)), before, 'the key file on disk is byte for byte what it was');
  assert.ok(!fs.existsSync(keyFileIn(d) + '.tmp'), 'and the temporary file is not left behind');
  const st = keyProtection();
  assert.equal(st.form, 'raw', 'the state still says the key is raw');
  assert.equal(st.migration, 'rename-failed', 'and names the failure, so a log can tell it from a machine with no keyring');
  assert.equal(makeStore(d, undefined).writable(), true, 'the library is not read-only over a failed migration');
  assert.deepEqual(makeStore(d, undefined).index().games.map(g => g.id), ['r1'], 'and it still opens');
});

test('no credential store and a failed migration are two different states, and neither carries the key', async () => {
  const d = dir();
  const plain = makeStore(d, undefined);
  await plain.putGame({ id: 'k1', pgn: '[White "e"]\n\n1. e4 *', ev: [[{ cp: 0, pv: [] }], [{ cp: 1, pv: [] }]], pm: [null, {}] });
  const raw = JSON.parse(fs.readFileSync(keyFileIn(d), 'utf8')).key;

  loadKey(keyFileIn(d), undefined);
  assert.deepEqual(keyProtection(), { form: 'raw', migration: 'no-store', created: false }, 'a machine with no keyring says so');

  const broken = {
    enc: () => {
      throw new Error('no keyring');
    },
    dec: () => {
      throw new Error('nothing to open');
    }
  };
  loadKey(keyFileIn(d), broken);
  assert.deepEqual(keyProtection(), { form: 'raw', migration: 'seal-failed', created: false }, 'a keyring that refused is its own state');

  const p = osStore();
  loadKey(keyFileIn(d), p);
  assert.deepEqual(keyProtection(), { form: 'os', migration: 'migrated', created: false }, 'and a successful one is a third');

  // The state is words only: the key is not in it, in any form a log or a diagnostics dump could
  // print. This is the assertion that keeps a future field from carrying bytes.
  const dumped = JSON.stringify(keyProtection());
  assert.equal(dumped.includes(raw), false, 'the key is not in the state');
  assert.equal(/[A-Za-z0-9+/]{40,}/.test(dumped), false, 'and no long base64 run is either');
  assert.deepEqual(Object.keys(keyProtection()).sort(), ['created', 'form', 'migration'], 'three words and a flag');
});

test('a new library on a machine with no keyring is the one case flagged for the warning', async () => {
  const d = dir();
  loadKey(keyFileIn(d), undefined);
  assert.equal(keyProtection().created, true, 'the launch that made it is told');
  loadKey(keyFileIn(d), undefined);
  assert.equal(keyProtection().created, false, 'the next launch is not');
});
