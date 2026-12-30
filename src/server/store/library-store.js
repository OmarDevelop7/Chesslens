'use strict';
/* The library on disk.
 *
 * It used to be one encrypted file holding every game, which meant every save re-encrypted and
 * rewrote all of it (measured: 959ms per save at 2000 games) and the whole decrypted library sat
 * in memory (644MB for the same library). Now the folder looks like this:
 *
 *   key.bin          the AES key, created on first run
 *   index.enc        the list the app draws: id, players, date, result, opening, accuracy
 *   games/<id>.enc   one game, whole, encrypted on its own
 *   settings.enc     the preferences
 *   library.enc      a library from an older version; read once, migrated, then renamed aside
 *
 * A save writes one small file plus the index; opening the app reads the index and nothing else.
 */
const fs = require('fs'),
  fsp = fs.promises,
  path = require('path');
const { loadKey, seal, open, aadV2, AAD_WRITE } = require('./crypto.js');

const GAME_RE = /^[a-z0-9]{1,16}$/;
const PROTO_RE = /"(__proto__|constructor|prototype)"\s*:/;
const CACHE = 6; // games kept decrypted in memory, for the one you have open

// What the library list needs, and nothing heavy: no pgn, no evaluations, no avatars. The heavy
// fields are dropped by omission rather than by destructuring them into names nothing reads.
const HEAVY = ['pgn', 'ev', 'pm'];
function toIndex(g) {
  const rest = {};
  for (const k of Object.keys(g)) if (!HEAVY.includes(k)) rest[k] = g[k];
  if (!g.meta) return rest;
  const head = {};
  for (const k of Object.keys(g.meta)) if (k !== 'av') head[k] = g.meta[k];
  return { ...rest, meta: head };
}

function makeStore(dir, protect, resolvedKey, onProgress) {
  fs.mkdirSync(dir, { recursive: true });
  const keyFile = path.join(dir, 'key.bin');
  const legacyFile = path.join(dir, 'library.enc');
  const indexFile = path.join(dir, 'index.enc');
  const settingsFile = path.join(dir, 'settings.enc');
  const gamesDir = path.join(dir, 'games');
  // The key a packaged build resolved before this store existed. It is cleared by setAside, because
  // that key belongs to the library that was just moved aside: the new, empty library needs a key of
  // its own, and one that is written down in its own key.bin.
  let seededKey = resolvedKey,
    key = null,
    index = [],
    settings = {},
    storeErr = null,
    storeCode = null,
    storeN = 0,
    degraded = false;
  /** @type {string|null} */
  let pendingAside = null;
  // The page shows this: the sentence is for the log, the code is what the interface translates.
  const note = (code, msg, n) => {
    storeErr = msg;
    storeCode = code;
    storeN = n || 0;
  };
  const cache = new Map();

  // The key is read once, on first use, and this store keeps its own copy: the primitives take a
  // key, they do not own one, so two stores in one process cannot end up sharing a key.
  const getKey = () => {
    if (key) return key;
    // F07: in a packaged build the key was resolved before this store existed, in the process that
    // owns it, because the OS credential store is not reachable from there. Everything below this
    // line is the same either way: the primitives take a key, they never own one.
    key = seededKey || loadKey(keyFile, protect);
    return key;
  };
  const encrypt = (obj, aad) => seal(getKey(), obj, aad);
  // Read with both additional-data values: the one a future build writes (kind and id), then the
  // constant this build still writes. Anything older opens, anything newer opens.
  const decrypt = (txt, kind, id) => open(getKey(), txt, [aadV2(kind, id), AAD_WRITE]);
  const FILE_MODE = 0o600; // the library is the user's alone: owner read and write, nothing else
  // F07: two writers, because startup and runtime have different needs. The runtime one is async -
  // a restore of 5,000 games used to block the whole process for 3.8 seconds - and backs off
  // between attempts instead of sleeping the thread. The startup one is synchronous because the
  // library is read once, before there is a window to freeze, and making the whole constructor
  // async would turn every read in the app into a promise for no gain the user can feel.
  //
  // They must stay in step: same order (write, flush, backup, rename, folder flush, copy fallback),
  // same six attempts, same set of retryable errors.
  const RETRY_CODES = ['EPERM', 'EBUSY', 'EACCES'];
  const RETRIES = 6;
  const BATCH = 50; // games per restore batch, with a turn of the loop between batches
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // The rename is a directory change; on POSIX the folder entry needs flushing too. A filesystem
  // that will not open its own folder is not one we can flush, and that is not an error here.
  const fsyncDir = async dir => {
    try {
      const dh = await fsp.open(dir, 'r');
      try {
        await dh.sync();
      } finally {
        await dh.close();
      }
    } catch (_) {
      return false;
    } // a filesystem that will not open its own folder cannot be flushed
  };
  const fsyncDirSync = dir => {
    try {
      const dfd = fs.openSync(dir, 'r');
      try {
        fs.fsyncSync(dfd);
      } finally {
        fs.closeSync(dfd);
      }
    } catch (_) {
      return false;
    } // a filesystem that will not open its own folder cannot be flushed
  };

  // F07: the writes are asynchronous now, so two requests can be in flight at once. They used to be
  // serialised by being synchronous - the second could not start until the first had finished - and
  // that property has to survive the change: two restores interleaving would each build their next
  // index from the same starting list and the later write would drop the earlier one's games. Every
  // mutation goes through this queue, one at a time, in the order it was asked for.
  let queue = Promise.resolve();
  /** @type {(fn: () => Promise<any>) => Promise<any>} */
  const serial = fn => {
    const run = queue.then(fn, fn);
    queue = run.then(
      () => {},
      () => {}
    );
    return run;
  };

  /* eslint-disable-next-line complexity -- one write is write, flush, back up, rename, retry with a
     growing wait, and a copy fallback. The steps are the contract; splitting them would hide the
     order that makes the file survive a power cut. */
  const writeEnc = async (file, obj, keepBackup = true, durable = true) => {
    if (degraded) throw Object.assign(new Error(storeErr || 'the library is not writable'), { code: 'store_readonly' });
    const tmp = file + '.tmp';
    await fsp.mkdir(path.dirname(file), { recursive: true });
    // Written, then flushed, then renamed. Without the flush a power cut can leave the rename
    // done and the contents empty - the atomic rename guarantees which name exists, not that the
    // bytes behind it reached the disk.
    const fh = await fsp.open(tmp, 'w', FILE_MODE);
    try {
      await fh.writeFile(encrypt(obj));
      // A single game is flushed here: the rename says which name exists, not that the bytes
      // behind it reached the disk. A bulk restore passes durable=false and pays for one flush of
      // the folder at the end instead of one per game, because a torn run is recoverable
      // (adoptOrphans finds the files that arrived) and a thousand fsyncs is not free.
      if (durable) await fh.sync();
    } finally {
      await fh.close();
    }
    if (keepBackup) {
      try {
        if (fs.existsSync(file)) await fsp.copyFile(file, file + '.bak');
      } catch (e) {}
    }
    // Windows can hold a file open for a moment (indexer, antivirus, another handle), and rename
    // over a locked file fails with EPERM/EBUSY. Wait a little longer each time, without holding
    // the loop: the point of the move is that the window keeps painting while this happens.
    for (let i = 0; i < RETRIES; i++) {
      try {
        await fsp.rename(tmp, file);
        if (durable && process.platform !== 'win32') await fsyncDir(path.dirname(file));
        return;
      } catch (e) {
        if (!RETRY_CODES.includes(e.code)) throw e;
        if (i === RETRIES - 1) {
          await fsp.copyFile(tmp, file);
          try {
            await fsp.unlink(tmp);
          } catch (_) {}
          return;
        }
        await sleep(25 * (i + 1));
      }
    }
  };

  /* A batch of restored games, flushed together. A folder fsync persists names, not contents:
     the rename is durable, the bytes behind it are not, so a power cut in the middle of a
     restore could leave a game file that exists and is empty. The per-game path flushes each
     file as it writes it; a restore flushes one batch at a time instead of one game at a time,
     which is where the speed comes from, and the folder is flushed once at the end. */
  const syncFiles = async files => {
    for (const f of files) {
      /** @type {import('fs/promises').FileHandle|null} */
      let fh = null;
      try {
        fh = await fsp.open(f, 'r+');
        await fh.sync();
      } catch (e) {
        /* a file that will not open for a flush is reported by the index write that follows */
      } finally {
        if (fh) await fh.close().catch(() => {});
      }
    }
  };

  // The startup writer: same sequence, no waiting. A rename held open by a scanner at startup is
  // answered by trying again immediately and then by the copy fallback, which is what the old
  // Atomics.wait loop did after six 25 ms sleeps - it just does not stall the process to get there.
  const writeEncSync = (file, obj, keepBackup = true) => {
    if (degraded) throw Object.assign(new Error(storeErr || 'the library is not writable'), { code: 'store_readonly' });
    const tmp = file + '.tmp';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const fd = fs.openSync(tmp, 'w', FILE_MODE);
    try {
      fs.writeFileSync(fd, encrypt(obj));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (keepBackup) {
      try {
        if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
      } catch (e) {}
    }
    for (let i = 0; i < RETRIES; i++) {
      try {
        fs.renameSync(tmp, file);
        if (process.platform !== 'win32') fsyncDirSync(path.dirname(file));
        return;
      } catch (e) {
        if (!RETRY_CODES.includes(e.code)) throw e;
        if (i === RETRIES - 1) {
          fs.copyFileSync(tmp, file);
          try {
            fs.unlinkSync(tmp);
          } catch (_) {}
          return;
        }
      }
    }
  };

  const gameFile = id => path.join(gamesDir, id + '.enc');
  // What is in games/, by name. Used to tell "there is nothing here" from "there are games here that
  // this machine's key will not open", which are two very different states to be in.
  const gameFiles = () => {
    try {
      return fs.readdirSync(gamesDir).filter(f => /^[a-z0-9]{1,16}\.enc$/.test(f));
    } catch (e) {
      return [];
    }
  };
  const remember = (id, g) => {
    cache.delete(id);
    cache.set(id, g);
    while (cache.size > CACHE) cache.delete(cache.keys().next().value);
  };
  // No .bak for the list: it is a list of what is in games/, so a damaged one is rebuilt from
  // them (which loses nothing) and the extra copy only doubled what every save had to write.
  // Startup writes go through the synchronous writer; everything the app does while it is running
  // goes through the async one. flushIndex is the same call for the runtime paths.
  const flushIndexSync = list => writeEncSync(indexFile, { v: 2, games: list === undefined ? index : list }, false);
  const flushIndex = async list => writeEnc(indexFile, { v: 2, games: list === undefined ? index : list }, false);

  // A library from an older version is split into the new layout once. The old file is renamed,
  // never deleted: if anything about the migration is wrong, the data is still there.
  const migrate = () => {
    let old = null,
      recovered = false;
    try {
      old = decrypt(fs.readFileSync(legacyFile, 'utf8'));
    } catch (e) {
      const unreadableKey = e && e.code === 'key_unreadable';
      if (!unreadableKey) {
        try {
          old = decrypt(fs.readFileSync(legacyFile + '.bak', 'utf8'));
          recovered = true;
          note('restored_backup', 'the library was restored from its backup');
        } catch (_) {}
      }
      if (!old) {
        if (unreadableKey) {
          degraded = true;
          note('key_unreadable', 'the key file could not be read, so the library was left untouched and changes will not be saved');
          return {};
        }
        try {
          fs.renameSync(legacyFile, legacyFile + '.corrupt-' + Date.now());
        } catch (_) {}
        note('moved_aside', 'the library could not be decrypted and was moved aside');
        return {};
      }
    }
    const games = Array.isArray(old.games) ? old.games : [];
    fs.mkdirSync(gamesDir, { recursive: true });
    // Ids are how a game is found on disk, and an old library can hold one this version would
    // never hand out (uppercase, punctuation, a duplicate). Those games used to be dropped from
    // the list while their file was still written: present on disk, invisible in the app. The id
    // is normalised here instead, because nothing outside the library ever refers to it.
    const seen = new Set();
    let failed = 0,
      renamed = 0;
    const moved = [];
    games.forEach((g, i) => {
      if (!g || typeof g !== 'object') {
        failed++;
        return;
      }
      const before = String(g.id || '');
      let id =
        before
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 16) || 'm' + i.toString(36);
      if (seen.has(id)) {
        let n = 2;
        while (seen.has(id + n.toString(36))) n++;
        id = (id.slice(0, 14) + n.toString(36)).slice(0, 16);
      }
      if (id !== before) renamed++;
      seen.add(id);
      g.id = id;
      try {
        writeEncSync(gameFile(id), g);
        moved.push(g);
      } catch (e) {
        failed++;
      }
    });
    // The list is merged, not replaced: a retry after a part-failed run must not drop the games the
    // first run already moved across, because they are no longer in the old file's list.
    const byId = new Map(index.map(g => [g.id, g]));
    for (const g of moved) byId.set(g.id, toIndex(g));
    index = [...byId.values()];
    flushIndexSync();
    if (renamed) note('renamed', renamed + ' game(s) had an id this version cannot use and were given a new one', renamed);
    if (failed) note('partial', failed + ' game(s) could not be moved to the new layout; the old library file is untouched', failed);
    else
      try {
        fs.renameSync(legacyFile, legacyFile + '.migrated-' + Date.now());
      } catch (_) {}
    // The old file carried the settings too, and they have to be written out here: the next start
    // has an index and no old file, so nothing else would ever put them back.
    const st = old.settings && typeof old.settings === 'object' && !Array.isArray(old.settings) ? old.settings : null;
    if (st && Object.keys(st).length) {
      try {
        writeEncSync(settingsFile, { settings: st });
      } catch (e) {}
    }
    return st || {};
  };

  // If index.enc is unreadable, every game file still holds a whole game: the list is rebuilt
  // from them rather than the library looking empty.
  const rebuildIndex = () => {
    let names = [];
    try {
      names = fs.readdirSync(gamesDir).filter(f => /^[a-z0-9]{1,16}\.enc$/.test(f));
    } catch (e) {
      return false;
    }
    const found = [];
    for (const f of names) {
      try {
        const g = decrypt(fs.readFileSync(path.join(gamesDir, f), 'utf8'));
        if (g && GAME_RE.test(String(g.id))) found.push(toIndex(g));
      } catch (e) {}
    }
    if (!found.length) return false;
    index = found;
    try {
      flushIndexSync();
    } catch (e) {}
    note('index_rebuilt', 'the library index was rebuilt from the saved games');
    return true;
  };

  // The key decides everything that follows: with a key that cannot be read, nothing can be
  // decrypted, and treating that as "the list is corrupt" would move files aside and leave the
  // app thinking it can still save. It is settled before any file is touched.
  let keyOk = true;
  try {
    getKey();
  } catch (e) {
    keyOk = false;
    degraded = true;
    // Two different dead ends, and the page offers a different way out of each: a key this machine
    // cannot read at all, and a key that belongs to another machine's credential store.
    note(e && e.code === 'key_os_locked' ? 'key_os_locked' : 'key_unreadable', String((e && e.message) || 'the key file could not be read'));
  }
  // A list that will not open is repaired from the games. When the games will not open either, the
  // key on this machine is not the key they were sealed with - a set-aside interrupted after the key
  // was moved, a key file deleted, a folder copied without its key. Calling that "the list could not
  // be read" left the app looking at an empty, writable library over games that were still on the
  // disk, and the next save wrote a new library on top of them. It is its own state: read-only,
  // named, and the games are left exactly as they are. It lives here rather than inside the catch so
  // the recovery does not add a nesting level to a constructor that already has more than the linter
  // allows.
  const recoverIndex = () => {
    if (rebuildIndex()) return;
    try {
      index = decrypt(fs.readFileSync(indexFile + '.bak', 'utf8')).games || [];
      note('index_backup', 'the library list was restored from its backup');
      return;
    } catch (_) {
      /* nothing decrypted: not the list, not the backup of it, and not one of the games */
    }
    if (gameFiles().length) {
      degraded = true;
      note('key_mismatch', 'the key on this machine does not open the games that are here, so the library was left untouched and nothing new will be saved');
      index = [];
      return;
    }
    try {
      fs.renameSync(indexFile, indexFile + '.corrupt-' + Date.now());
    } catch (_) {}
    index = [];
    note('index_unreadable', 'the library list could not be read');
  };
  try {
    if (!keyOk) {
      /* nothing to read: the library stays as it is on disk */
    } else if (fs.existsSync(indexFile)) {
      try {
        index = decrypt(fs.readFileSync(indexFile, 'utf8')).games || [];
      } catch (e) {
        recoverIndex();
      }
      // A migration that failed partway leaves the old file behind and an index that holds only the
      // games that made it. Retrying here is what stops those games from being on disk and invisible
      // for good: the rename-aside only happens when a whole migration succeeds.
      if (fs.existsSync(legacyFile)) migrate();
    } else if (fs.existsSync(legacyFile)) {
      settings = migrate() || {};
    } else if (!rebuildIndex() && gameFiles().length) {
      // No list, and games that will not open: the same state as above, reached by the other door.
      degraded = true;
      note('key_mismatch', 'the key on this machine does not open the games that are here, so the library was left untouched and nothing new will be saved');
    }
  } catch (e) {
    degraded = true;
    if (!storeCode) note('read_failed', 'the library could not be read, so changes will not be saved');
  }

  // Settings live in their own file. A library written by an older version still carries them
  // inside library.enc, so they are read from there when the separate file is not there yet.
  try {
    if (fs.existsSync(settingsFile)) {
      const s2 = decrypt(fs.readFileSync(settingsFile, 'utf8'));
      if (s2 && typeof s2.settings === 'object' && s2.settings) settings = s2.settings;
    }
  } catch (e) {
    if (!storeCode) note('settings_unreadable', 'the settings could not be read, so the saved preferences were left at their defaults');
  }

  // A restore writes every game file and then one index. Killed in between, those files are on disk
  // and the list has never heard of them: present, invisible, and never shown again. The index is
  // only a cache of what is in games/, which is the order the rest of this file already trusts, so
  // the missing ones are added back rather than the files being thrown away. Writing the index first
  // would be the other repair, and it would advertise games that were never written.
  const adoptOrphans = () => {
    let names = [];
    try {
      names = fs.readdirSync(gamesDir).filter(f => /^[a-z0-9]{1,16}\.enc$/.test(f));
    } catch (e) {
      return;
    }
    const known = new Set(index.map(g => g.id));
    const extra = [];
    for (const f of names) {
      const id = f.slice(0, -4);
      if (known.has(id)) continue;
      try {
        const g = decrypt(fs.readFileSync(path.join(gamesDir, f), 'utf8'));
        // The id inside has to be the id on the file, or the list would point at the wrong game.
        if (g && typeof g.id === 'string' && g.id === id && typeof g.pgn === 'string' && g.pgn.length < 300000 && Array.isArray(g.ev)) extra.push(toIndex(g));
      } catch (e) {}
    }
    if (!extra.length) return;
    index = [...extra, ...index];
    try {
      flushIndexSync();
    } catch (e) {}
    note('adopted', extra.length + ' game(s) found on disk were added back to the list', extra.length);
  };
  // The other direction: a row in the list whose game file is not there. A delete writes the index
  // and then removes the file, so a delete whose index write failed leaves one behind, and so does
  // a file removed outside the app. The list is a cache of what is in games/, so the row goes; it
  // answered 404 when opened and could never be repaired. Counted, so the page can say it happened.
  const pruneMissing = () => {
    if (!index.length) return;
    const keep = index.filter(m => m && typeof m.id === 'string' && GAME_RE.test(m.id) && fs.existsSync(gameFile(m.id)));
    const gone = index.length - keep.length;
    if (!gone) return;
    index = keep;
    try {
      flushIndexSync();
    } catch (e) {}
    if (!storeCode) note('pruned', gone + ' row(s) in the list had no game file and were removed', gone);
  };
  if (keyOk) {
    adoptOrphans();
    pruneMissing();
  }

  // A game is spread into other objects all over the page (the card, the index, the open game), and
  // a "__proto__" key travels with it: settings were checked for that, games were not. Both are now.
  // F07: the prototype check used to be `JSON.stringify(g)` matched against a regex, which builds
  // the whole game as a string - about 250 MB across a 5,000-game restore, synchronously, before a
  // single file is written. That was the 400 ms stall the probe kept finding. Walking the own keys
  // asks the same question without building anything.
  const MAX_GAME_DEPTH = 20; // a game is four levels deep; this is a guard against input that is not
  const hasProtoKey = (v, depth = 0) => {
    if (!v || typeof v !== 'object' || depth > MAX_GAME_DEPTH) return false;
    for (const k of Object.keys(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
      if (hasProtoKey(v[k], depth + 1)) return true;
    }
    return false;
  };
  const checkBatch = batch => {
    for (const g of batch) if (!okGame(g)) throw Object.assign(new Error('bad game'), { code: 'bad_game' });
  };
  const okGame = g =>
    g &&
    typeof g.id === 'string' &&
    GAME_RE.test(g.id) &&
    typeof g.pgn === 'string' &&
    g.pgn.length < 300000 &&
    Array.isArray(g.ev) &&
    g.ev.length <= 1000 &&
    !hasProtoKey(g);
  // Reading one game, and saying why when it does not come back. A single null for all of them made
  // four different things look like the same thing: no such game, a file that is not there, a file
  // that is there and will not open, and a file that holds a different game. The page said "could
  // not load this game" for every one, and the route said 404 - "not found" - even when the file was
  // sitting on the disk and the library simply could not open it.
  const readGameState = id => {
    if (!GAME_RE.test(String(id))) return { code: 'bad_id' };
    const hit = cache.get(id);
    if (hit) {
      remember(id, hit);
      return { g: hit };
    }
    let txt;
    try {
      txt = fs.readFileSync(gameFile(id), 'utf8');
    } catch (e) {
      // A file that is not there is a game that is not there. A file that is there and cannot be
      // read at all is not the same thing, and must not be reported as missing.
      return { code: e && e.code === 'ENOENT' ? 'missing' : 'unreadable' };
    }
    let g;
    try {
      g = decrypt(txt, 'game', id);
    } catch (e) {
      return { code: 'unreadable' };
    }
    // The file name is the id, so a swapped or copied games/<id>.enc would show one game's
    // content under another's name. The pattern check let that through; the id has to be the
    // one that was asked for.
    if (!g || g.id !== id) return { code: 'mismatched' };
    remember(id, g);
    return { g };
  };
  const readGame = id => readGameState(id).g || null;

  // The folder a set-aside would move the library into. It is named once, when the page asks where
  // the games will go, and that same name is used when the second click comes: the folder the user
  // was shown is the folder the files land in, even if the two clicks are a minute apart.
  const asideTarget = () => {
    if (pendingAside) return pendingAside;
    const base = path.join(dir, 'library-set-aside-' + new Date().toISOString().replace(/[:.]/g, '-'));
    // Two set-asides in the same millisecond would otherwise be handed the same folder, and the
    // second would move the new library's files in on top of the first one's.
    let to = base;
    for (let i = 2; fs.existsSync(to); i++) to = base + '-' + i;
    pendingAside = to;
    return to;
  };

  return {
    index: () => ({ settings, games: index }),
    previewAside: asideTarget,
    game: readGame,
    // The same read, with the reason when there is no game: { g } or { code }.
    gameRead: readGameState,
    // No cap: a library that quietly drops the oldest game to make room for a new one loses data
    // the user never agreed to lose. Growth is the user's call.
    // The list in memory changes only after the list on disk was written: a failed index write
    // used to leave the app showing a game that was never saved.
    putGame(g) {
      return serial(async () => {
        if (!okGame(g)) throw Object.assign(new Error('bad game'), { code: 'bad_game' });
        await writeEnc(gameFile(g.id), g);
        const next = [toIndex(g), ...index.filter(x => x.id !== g.id)];
        await flushIndex(next);
        index = next;
        remember(g.id, g);
      });
    },
    // A restore used to send one game at a time, and every one of those writes re-encrypted the
    // games already restored. The whole set goes in with one index write; a bad entry rejects the
    // request instead of being dropped silently.
    putGames(list) {
      return serial(async () => {
        if (!Array.isArray(list) || list.length > 20000) throw Object.assign(new Error('bad games'), { code: 'bad_game' });
        // Checking the whole list before writing anything keeps a bad entry from leaving a half
        // restore behind, but doing it in one pass is itself a stall - walking 5,000 games is about
        // 400 ms of synchronous work, which is what the probe kept finding at the start of the fill.
        // The check is pure, so it can be done in the same batches as the writes, with a turn of the
        // loop between them, and the answer is the same: nothing is written until every game is good.
        for (let i = 0; i < list.length; i += BATCH) {
          checkBatch(list.slice(i, i + BATCH));
          await new Promise(r => setTimeout(r, 0));
        }
        const seen = new Set();
        list = list.filter(g => {
          if (seen.has(g.id)) return false;
          seen.add(g.id);
          return true;
        });
        await fsp.mkdir(gamesDir, { recursive: true });
        // F07 part 3: fifty at a time, then a turn of the loop. Awaiting each file already keeps the
        // loop alive between writes, but a restore is thousands of them back to back and the page
        // wants to say how far along it is; the batch boundary is where that is cheap to do.
        for (let i = 0; i < list.length; i += BATCH) {
          const batch = list.slice(i, i + BATCH);
          for (const g of batch) await writeEnc(gameFile(g.id), g, false, false);
          await syncFiles(batch.map(g => gameFile(g.id)));
          if (onProgress) onProgress(Math.min(i + batch.length, list.length), list.length);
          await new Promise(r => setTimeout(r, 0));
        }
        // The folder is flushed once, after the last batch's files were flushed: the names are
        // durable from the renames and the contents from syncFiles, so the index written below
        // names files whose bytes are on the disk rather than in the page cache.
        try {
          if (process.platform !== 'win32') await fsyncDir(gamesDir);
        } catch (e) {
          /* a folder that will not flush is no worse than the per-file path on this machine */
        }
        const next = [...list.map(toIndex), ...index.filter(x => !seen.has(x.id))];
        await flushIndex(next);
        index = next;
        for (const g of list) remember(g.id, g);
        return list.length;
      });
    },
    // The game file goes first and the list second. The other way round the page was told the game
    // was gone and dropped the row while the file was still on disk, and the next start put it
    // back: a delete that quietly undid itself. A file that cannot be removed now (EPERM/EBUSY from
    // an antivirus or the Windows indexer holding it open) is a failure the caller has to hear
    // about, so the list keeps the game and the page keeps the row.
    async delGame(id) {
      if (GAME_RE.test(String(id))) {
        try {
          fs.unlinkSync(gameFile(id));
        } catch (e) {
          // Nothing to remove is the outcome that was asked for. Anything else is not.
          if (e.code !== 'ENOENT') throw Object.assign(new Error('the game file could not be removed: ' + (e.code || e.message)), { code: 'delete_failed' });
        }
        // The previous copy is not read by anything (the game file itself is the record), so a
        // stale one left behind costs nothing and is not a reason to fail the delete.
        try {
          fs.unlinkSync(gameFile(id) + '.bak');
        } catch (e) {}
      }
      const next = index.filter(x => x.id !== id);
      await flushIndex(next);
      index = next;
      cache.delete(id);
    },
    async setSettings(s) {
      // Every rejection here carries code 'bad_settings' so the HTTP layer answers 400: a bare
      // Error fell through to the catch-all and came back as a 500, which reads like the app
      // broke rather than like the caller sent the wrong shape.
      if (!s || typeof s !== 'object' || Array.isArray(s) || JSON.stringify(s).length > 1048576)
        throw Object.assign(new Error('bad settings'), { code: 'bad_settings' });
      // No prototype keys: settings get spread into objects all over the page, and a
      // "__proto__" key would land on Object.prototype instead of on the settings object.
      if (PROTO_RE.test(JSON.stringify(s))) throw Object.assign(new Error('bad settings'), { code: 'bad_settings' });
      settings = s;
      // Through the queue, like the game writes: two saves can overlap (a language switch while the
      // volume debounce fires), and the temp name is the file's own, so an unserialised pair writes
      // the same temp twice and the second rename finds nothing to move - ENOENT, which is not in the
      // retry list, and the route answers 500 for a save that was perfectly valid.
      await serial(() => writeEnc(settingsFile, { settings }));
    },
    // Deleting does not need the key: it removes files. That matters most in the one state where
    // the library cannot be read at all, because clearing it is then the only recovery a user has.
    // The index write is attempted for a healthy store and skipped when the key is unreadable; the
    // next start finds no games and no list, and comes up empty rather than degraded.
    async wipe() {
      return serial(async () => {
        index = [];
        cache.clear();
        try {
          for (const f of fs.readdirSync(gamesDir))
            if (/\.enc(\.bak)?$/.test(f)) {
              try {
                fs.unlinkSync(path.join(gamesDir, f));
              } catch (e) {}
            }
        } catch (e) {}
        // The settings are not part of the library: the dialog says every game and every analysis
        // will be removed, and a preference - the language, the board colours, the level - is not
        // one of those. Deleting settings.enc here reset all of them on the next start without
        // saying so.
        for (const f of [indexFile, indexFile + '.bak', legacyFile, legacyFile + '.bak']) {
          try {
            fs.unlinkSync(f);
          } catch (e) {}
        }
        if (!degraded) {
          try {
            await flushIndex([]);
          } catch (e) {}
        }
      });
    },
    // The way out of a library this machine cannot open: put every file that makes it up into a
    // folder beside it, untouched, and start an empty library in the folder itself. Nothing is
    // deleted, so the games are still there if the machine that made them comes back, and the app
    // is usable now instead of refusing to save anything for ever.
    async setAside() {
      return serial(async () => {
        const to = asideTarget();
        fs.mkdirSync(to, { recursive: true });
        for (const f of [keyFile, keyFile + '.tmp', indexFile, indexFile + '.bak', settingsFile, legacyFile, legacyFile + '.bak']) {
          try {
            if (fs.existsSync(f)) fs.renameSync(f, path.join(to, path.basename(f)));
          } catch (e) {}
        }
        try {
          if (fs.existsSync(gamesDir)) fs.renameSync(gamesDir, path.join(to, 'games'));
        } catch (e) {}
        key = null;
        // The seeded key went into the folder with the library it belongs to. Without this the store
        // would keep sealing the new library with the old key and never write a key.bin for it, so
        // the next launch would mint a fresh key and every game saved in between would be lost.
        seededKey = null;
        index = [];
        settings = {};
        cache.clear();
        degraded = false;
        storeErr = null;
        storeCode = null;
        storeN = 0;
        getKey(); // mints a fresh key.bin for the new, empty library
        await flushIndex([]);
        pendingAside = null;
        return to;
      });
    },
    // A backup has to carry the whole game, not the index the page loads at startup: the index
    // drops pgn, ev and pm, so a backup built from it restores games with no moves and no analysis.
    // It is handed out one game at a time instead of collected into an array: at 5,000 games the
    // array held every decrypted game at once (about 110MB), the route stringified it into a second
    // copy, and a weak PC felt it. `write` is awaited, so the caller can wait for the socket before
    // the next game is read. The count of games that could not be read comes back at the end.
    async exportEach(write) {
      let n = 0,
        skipped = 0;
      for (const m of index) {
        const g = readGame(m.id);
        if (!g) {
          skipped++;
          continue;
        }
        await write(JSON.stringify(g));
        n++;
      }
      return { n, skipped };
    },
    error: () => storeErr,
    code: () => storeCode,
    count: () => storeN,
    writable: () => !degraded,
    file: indexFile,
    dir
  };
}

module.exports = { makeStore, toIndex, GAME_RE };
