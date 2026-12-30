// @ts-nocheck - these fakes stand in for a process table and a credential store; the shapes are
// the point of the test.
'use strict';
// F07: the store moves into its own process, and the OS credential store does not come with it - a
// utility process gets `net` and `systemPreferences`, not `safeStorage`. So the key is resolved once,
// at startup, over the message port. These tests pin the asynchronous resolver to the same policy
// the synchronous one has, so the two cannot drift apart.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  crypto = require('crypto');
const { loadKey, resolveKey, readKeyState } = require('../src/server/store/crypto.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cl-key-'));
const KEY = crypto.randomBytes(32);
// Stands in for main: the credential store is a transform, and the test can see what crossed.
const ioFor = (key = KEY) => {
  const seen = { sealed: 0, unlocked: 0 };
  return {
    seen,
    io: {
      seal: async b => {
        seen.sealed++;
        return Buffer.concat([Buffer.from('OS:'), b]);
      },
      unlock: async b => {
        seen.unlocked++;
        if (!b.slice(0, 3).equals(Buffer.from('OS:'))) throw new Error('not ours');
        return b.slice(3);
      }
    }
  };
};

test('a missing key file is minted and sealed by main, and the file records that', async () => {
  const d = dir(),
    f = path.join(d, 'key.bin');
  const { io, seen } = ioFor();
  const key = await resolveKey(f, io);
  assert.equal(key.length, 32);
  assert.equal(seen.sealed, 1, 'one call to main, at startup');
  const stored = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(stored.form, 'os');
  // What protects the file is different on each platform, and the assertion says which.
  // POSIX: the 0600 mode is the protection - it is what stops another account on the machine
  // reading the key. Windows has no file mode at all (chmod is a no-op there and every file
  // reports 0666), so asserting a mode would test the runner, not the app. The key is protected
  // there by the two things that are true instead: the file holds the key sealed by the OS
  // credential store (form 'os' - DPAPI on Windows, scoped to the logged-in user, so a copy of the
  // file is useless to anyone else), and it lives under %APPDATA%, whose ACL admits that user
  // alone. The sealed form is asserted on Windows for that reason.
  if (process.platform === 'win32') {
    assert.equal(stored.form, 'os', 'on Windows the seal is the protection, and it is present');
  } else {
    assert.equal(fs.statSync(f).mode & 0o777, 0o600, "the key file is the user's alone");
  }
});

test('a sealed key opens through main, once', async () => {
  const d = dir(),
    f = path.join(d, 'key.bin');
  fs.writeFileSync(f, JSON.stringify({ v: 2, form: 'os', key: Buffer.concat([Buffer.from('OS:'), KEY]).toString('base64') }));
  const { io, seen } = ioFor();
  const key = await resolveKey(f, io);
  assert.deepEqual(key, KEY);
  assert.equal(seen.unlocked, 1);
});

// This used to assert that a raw key is read without a single call to main. That was the old
// policy, and the security review changed it: a library whose key sits on the disk in the clear is
// sealed as soon as a credential store is there to hold it. So the raw key is read, sealed once,
// and the file says so from then on - the cost is one seal and one check on the launch that
// migrates, and one unlock per launch after it, which is what a library made with a keyring has
// always paid.
test('a raw key is read, sealed once, and never sealed again', async () => {
  const d = dir(),
    f = path.join(d, 'key.bin');
  fs.writeFileSync(f, JSON.stringify({ v: 2, form: 'raw', key: KEY.toString('base64') }));
  const { io, seen } = ioFor();
  assert.deepEqual(await resolveKey(f, io), KEY, 'the same key comes back');
  assert.equal(seen.sealed, 1, 'and it is handed to the credential store once');
  const stored = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(stored.form, 'os', 'the file now says the OS holds it');
  // Whether the key is still legible inside the blob is the credential store's business, and this
  // stand-in does not encrypt at all - it prefixes the bytes. The assertion that the clear key is
  // gone lives in test/keys.test.js, where the stand-in actually transforms them.
  seen.sealed = 0;
  seen.unlocked = 0;
  assert.deepEqual(await resolveKey(f, io), KEY, 'the next launch reads it the sealed way');
  assert.equal(seen.sealed, 0, 'and does not seal it again');
  assert.equal(seen.unlocked, 1, 'one unlock, which is what an OS-held key costs');
});

test('when main refuses, the failure is key_os_locked - never a plaintext fallback, never a new key', async () => {
  const d = dir(),
    f = path.join(d, 'key.bin');
  const body = JSON.stringify({ v: 2, form: 'os', key: Buffer.from('sealed-by-another-machine').toString('base64') });
  fs.writeFileSync(f, body);
  const io = {
    seal: async () => {
      throw new Error('should not seal');
    },
    unlock: async () => {
      throw new Error('refused');
    }
  };
  await assert.rejects(
    () => resolveKey(f, io),
    e => e.code === 'key_os_locked'
  );
  assert.equal(fs.readFileSync(f, 'utf8'), body, 'the file on disk is untouched');
});

test('with no credential store at all, a sealed key refuses rather than inventing one', async () => {
  const d = dir(),
    f = path.join(d, 'key.bin');
  const body = JSON.stringify({ v: 2, form: 'os', key: Buffer.from('blob').toString('base64') });
  fs.writeFileSync(f, body);
  await assert.rejects(
    () => resolveKey(f, null),
    e => e.code === 'key_os_locked'
  );
  assert.equal(fs.readFileSync(f, 'utf8'), body);
});

test('a file written before the marker is tried both ways, as the synchronous path does', async () => {
  const d = dir(),
    f = path.join(d, 'key.bin');
  fs.writeFileSync(f, Buffer.concat([Buffer.from('OS:'), KEY])); // the bare OS blob
  const { io } = ioFor();
  assert.deepEqual(await resolveKey(f, io), KEY);

  const d2 = dir(),
    f2 = path.join(d2, 'key.bin');
  fs.writeFileSync(f2, KEY); // the bare key
  assert.deepEqual(await resolveKey(f2, ioFor().io), KEY);
});

test('the asynchronous resolver and the synchronous loader agree on every shape of file', async () => {
  const syncProtect = { enc: b => Buffer.concat([Buffer.from('OS:'), b]), dec: b => b.slice(3) };
  const shapes = [
    ['missing', null],
    ['raw', JSON.stringify({ v: 2, form: 'raw', key: KEY.toString('base64') })],
    ['os', JSON.stringify({ v: 2, form: 'os', key: Buffer.concat([Buffer.from('OS:'), KEY]).toString('base64') })],
    ['legacy-os', Buffer.concat([Buffer.from('OS:'), KEY])],
    ['legacy-raw', KEY]
  ];
  for (const [name, body] of shapes) {
    const a = dir(),
      b = dir();
    if (body) {
      fs.writeFileSync(path.join(a, 'key.bin'), body);
      fs.writeFileSync(path.join(b, 'key.bin'), body);
    }
    const sync = loadKey(path.join(a, 'key.bin'), syncProtect);
    const async_ = await resolveKey(path.join(b, 'key.bin'), ioFor().io);
    if (name === 'missing') {
      // Both mint a fresh key, so the keys cannot be equal; what has to match is the shape: 32
      // bytes, and a file that says it is sealed by the credential store.
      assert.equal(sync.length, 32);
      assert.equal(async_.length, 32);
      assert.deepEqual(readKeyState(path.join(a, 'key.bin')).kind, readKeyState(path.join(b, 'key.bin')).kind);
      continue;
    }
    assert.deepEqual(async_, sync, name + ': the two paths must resolve the same key');
    assert.deepEqual(readKeyState(path.join(a, 'key.bin')).kind, readKeyState(path.join(b, 'key.bin')).kind, name + ': same reading of the file');
  }
});
