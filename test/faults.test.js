'use strict';
// What happens when the disk says no. Every one of these is a way a library can be damaged if the
// code assumes writes succeed, so each is exercised against a real folder.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { makeStore } = require('../src/server/store/library-store.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cl-fault-'));
const game = id => ({ id, pgn: '1. e4 e5 *', ev: [[{ cp: 1, pv: ['e2e4'] }], [{ cp: 2, pv: [] }]], pm: [{}, {}], w: 'A', b: 'B', S: { aw: 80, ab: 70 } });

test('a disk that refuses writes is reported, and the library still opens', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('a1'));
  // A read-only folder cannot be faked with chmod on Windows, so every write refuses instead.
  // F07 moved the store's writes to fs.promises, so the refusal is injected at the open the async
  // writer starts with - the same disk saying the same thing, at the seam that exists now.
  const real = { w: fs.writeFileSync, c: fs.copyFileSync, r: fs.renameSync, o: fs.promises.open };
  const deny = () => {
    const e = new Error('EACCES: permission denied');
    e.code = 'EACCES';
    throw e;
  };
  fs.writeFileSync = deny;
  fs.copyFileSync = deny;
  fs.renameSync = deny;
  fs.promises.open = async () => deny();
  let threw = null;
  try {
    await s.putGame(game('a2'));
  } catch (e) {
    threw = e;
  } finally {
    fs.writeFileSync = real.w;
    fs.copyFileSync = real.c;
    fs.renameSync = real.r;
    fs.promises.open = real.o;
  }
  assert.ok(threw, 'the save was refused');
  assert.deepEqual(
    s.index().games.map(g => g.id),
    ['a1'],
    'and the failed save did not land in the list'
  );
  const again = makeStore(d);
  assert.equal(again.index().games.length, 1, 'the library still reads');
  assert.equal(again.game('a1').pgn, game('a1').pgn, 'and the game is intact');
});

test('a key file that is not a key does not become a new key', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('k1'));
  fs.writeFileSync(path.join(d, 'key.bin'), Buffer.from('short')); // not 32 bytes
  const again = makeStore(d);
  assert.equal(again.writable(), false, 'writes are refused');
  assert.match(again.error() || '', /key/i);
  assert.equal(again.code(), 'key_unreadable', 'and the interface has a code it can translate');
  assert.ok(fs.existsSync(path.join(d, 'games', 'k1.enc')), 'and the library was not touched');
});

test('a damaged index is rebuilt from the games, which is what it was a list of', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('b1'));
  await s.putGame(game('b2'));
  fs.writeFileSync(path.join(d, 'index.enc'), '{"v":2,"games":[{"id":');
  const again = makeStore(d);
  assert.equal(again.index().games.length, 2, 'both games are back in the list');
  assert.match(again.error() || '', /rebuilt/);
  assert.equal(again.code(), 'index_rebuilt');
  assert.ok(again.game('b1') && again.game('b2'), 'and both are readable');
});

test('when neither the list nor the games can be read it says so instead of guessing', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('f1'));
  fs.writeFileSync(path.join(d, 'index.enc'), 'rubbish');
  fs.rmSync(path.join(d, 'games'), { recursive: true, force: true });
  const again = makeStore(d);
  assert.equal(again.index().games.length, 0, 'an empty list, not a made-up one');
  assert.match(again.error() || '', /could not be read/);
  assert.ok(
    fs.readdirSync(d).some(f => /^index\.enc\.corrupt-/.test(f)),
    'and the damaged list is kept aside, not deleted'
  );
});

test('a disk that fills up mid-save leaves the library as it was', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('c1'));
  const real = { o: fs.promises.open, w: fs.writeFileSync };
  let calls = 0;
  // The disk fills up on the first write of a game body. F07 made that write asynchronous, so the
  // failure is injected through the handle the writer opens rather than through the sync call it
  // used to make; the disk is doing the same thing to the same save.
  const full = {
    writeFile: async () => {
      const e = new Error('ENOSPC: no space left on device');
      e.code = 'ENOSPC';
      throw e;
    },
    sync: async () => {},
    close: async () => {}
  };
  fs.promises.open = async (f, ...rest) => (++calls === 1 ? full : real.o.call(fs.promises, f, ...rest));
  fs.writeFileSync = (f, data, o) => {
    const isGameWrite = typeof f === 'number' || String(f).includes('games');
    if (isGameWrite && ++calls === 1) {
      const e = new Error('ENOSPC: no space left on device');
      e.code = 'ENOSPC';
      throw e;
    }
    return real.w(f, data, o);
  };
  try {
    await assert.rejects(() => s.putGame(game('c2')), /ENOSPC/);
  } finally {
    fs.promises.open = real.o;
    fs.writeFileSync = real.w;
  }
  assert.deepEqual(
    s.index().games.map(g => g.id),
    ['c1'],
    'the list is unchanged'
  );
  const again = makeStore(d);
  assert.deepEqual(
    again.index().games.map(g => g.id),
    ['c1'],
    'and so is the library on disk'
  );
  assert.equal(again.game('c2'), null, 'the game that failed to save is not half-there');
});

test('settings that cannot be read fall back to defaults instead of breaking the library', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('d1'));
  await s.setSettings({ lang: 'ar', theme: 'dark' });
  fs.writeFileSync(path.join(d, 'settings.enc'), 'not a settings file');
  const again = makeStore(d);
  assert.equal(again.index().games.length, 1, 'the library is fine');
  assert.deepEqual(again.index().settings, {}, 'settings are back to defaults');
  assert.match(again.error() || '', /settings/i, 'and it says so: ' + again.error());
});

test('a game file that is garbage does not poison the library', async () => {
  const d = dir();
  const s = makeStore(d);
  await s.putGame(game('e1'));
  await s.putGame(game('e2'));
  fs.writeFileSync(path.join(d, 'games', 'e1.enc'), 'garbage');
  const again = makeStore(d);
  assert.equal(again.index().games.length, 2, 'the list still has both');
  assert.equal(again.game('e1'), null, 'the unreadable one cannot be opened');
  assert.ok(again.game('e2'), 'and the other one still can');
  const got = [];
  const out = await again.exportEach(t => {
    got.push(JSON.parse(t));
  });
  assert.equal(got.length, 1);
  assert.equal(out.skipped, 1, 'a backup says one was left out');
});
