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
const { loadKey, readKeyFile, resolveKey } = require('../src/server/store/crypto.js');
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
  // The keyring turned up later. The file is not rewritten: a key that opens today must keep
  // opening tomorrow, and the store that holds it is the one thing that can change under us.
  assert.deepEqual(loadKey(keyFileIn(d), osStore()), minted, 'and reads back where a store exists now');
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
