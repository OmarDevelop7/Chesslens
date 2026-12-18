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
const fs = require('fs'), path = require('path');
const { loadKey, seal, open } = require('./crypto.js');

const GAME_RE = /^[a-z0-9]{1,16}$/;
const PROTO_RE = /"(__proto__|constructor|prototype)"\s*:/;
const CACHE = 6;                       // games kept decrypted in memory, for the one you have open

// What the library list needs, and nothing heavy: no pgn, no evaluations, no avatars.
function toIndex(g) {
  const { pgn, ev, pm, meta, ...rest } = g;
  if (!meta) return rest;
  const { av, ...head } = meta;
  return { ...rest, meta: head };
}

function makeStore(dir, protect) {
  fs.mkdirSync(dir, { recursive: true });
  const keyFile = path.join(dir, 'key.bin');
  const legacyFile = path.join(dir, 'library.enc');
  const indexFile = path.join(dir, 'index.enc');
  const settingsFile = path.join(dir, 'settings.enc');
  const gamesDir = path.join(dir, 'games');
  let key = null, index = [], settings = {}, storeErr = null, storeCode = null, storeN = 0, degraded = false;
  /** @type {string|null} */
  let pendingAside = null;
  // The page shows this: the sentence is for the log, the code is what the interface translates.
  const note = (code, msg, n) => { storeErr = msg; storeCode = code; storeN = n || 0; };
  const cache = new Map();

  // The key is read once, on first use, and this store keeps its own copy: the primitives take a
  // key, they do not own one, so two stores in one process cannot end up sharing a key.
  const getKey = () => {
    if (key) return key;
    key = loadKey(keyFile, protect);
    return key;
  };
  const encrypt = obj => seal(getKey(), obj);
  const decrypt = txt => open(getKey(), txt);
  const writeEnc = (file, obj, keepBackup = true) => {
    if (degraded) throw Object.assign(new Error(storeErr || 'the library is not writable'), { code: 'store_readonly' });
    const tmp = file + '.tmp';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, encrypt(obj), { mode: 0o600 });
    if (keepBackup) { try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch (e) {} }
    // Windows can hold a file open for a moment (indexer, antivirus, another handle), and rename
    // over a locked file fails with EPERM/EBUSY. Retry briefly, then fall back to a copy.
    for (let i = 0; i < 6; i++) {
      try { fs.renameSync(tmp, file); return; }
      catch (e) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
        if (i === 5) { fs.copyFileSync(tmp, file); try { fs.unlinkSync(tmp); } catch (_) {} return; }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
  };
  const gameFile = id => path.join(gamesDir, id + '.enc');
  const remember = (id, g) => {
    cache.delete(id); cache.set(id, g);
    while (cache.size > CACHE) cache.delete(cache.keys().next().value);
  };
  // No .bak for the list: it is a list of what is in games/, so a damaged one is rebuilt from
  // them (which loses nothing) and the extra copy only doubled what every save had to write.
  const flushIndex = (list) => writeEnc(indexFile, { v: 2, games: list === undefined ? index : list }, false);

  // A library from an older version is split into the new layout once. The old file is renamed,
  // never deleted: if anything about the migration is wrong, the data is still there.
  const migrate = () => {
    let old = null, recovered = false;
    try { old = decrypt(fs.readFileSync(legacyFile, 'utf8')); }
    catch (e) {
      const unreadableKey = e && e.code === 'key_unreadable';
      if (!unreadableKey) {
        try { old = decrypt(fs.readFileSync(legacyFile + '.bak', 'utf8')); recovered = true; note('restored_backup', 'the library was restored from its backup'); }
        catch (_) {}
      }
      if (!old) {
        if (unreadableKey) { degraded = true; note('key_unreadable', 'the key file could not be read, so the library was left untouched and changes will not be saved'); return {}; }
        try { fs.renameSync(legacyFile, legacyFile + '.corrupt-' + Date.now()); } catch (_) {}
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
    let failed = 0, renamed = 0;
    const moved = [];
    games.forEach((g, i) => {
      if (!g || typeof g !== 'object') { failed++; return; }
      const before = String(g.id || '');
      let id = before.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || ('m' + i.toString(36));
      if (seen.has(id)) { let n = 2; while (seen.has(id + n.toString(36))) n++; id = (id.slice(0, 14) + n.toString(36)).slice(0, 16); }
      if (id !== before) renamed++;
      seen.add(id);
      g.id = id;
      try { writeEnc(gameFile(id), g); moved.push(g); } catch (e) { failed++; }
    });
    // The list is merged, not replaced: a retry after a part-failed run must not drop the games the
    // first run already moved across, because they are no longer in the old file's list.
    const byId = new Map(index.map(g => [g.id, g]));
    for (const g of moved) byId.set(g.id, toIndex(g));
    index = [...byId.values()];
    flushIndex();
    if (renamed) note('renamed', renamed + ' game(s) had an id this version cannot use and were given a new one', renamed);
    if (failed) note('partial', failed + ' game(s) could not be moved to the new layout; the old library file is untouched', failed);
    else try { fs.renameSync(legacyFile, legacyFile + '.migrated-' + Date.now()); } catch (_) {}
    // The old file carried the settings too, and they have to be written out here: the next start
    // has an index and no old file, so nothing else would ever put them back.
    const st = old.settings && typeof old.settings === 'object' && !Array.isArray(old.settings) ? old.settings : null;
    if (st && Object.keys(st).length) { try { writeEnc(settingsFile, { settings: st }); } catch (e) {} }
    return st || {};
  };

  // If index.enc is unreadable, every game file still holds a whole game: the list is rebuilt
  // from them rather than the library looking empty.
  const rebuildIndex = () => {
    let names = [];
    try { names = fs.readdirSync(gamesDir).filter(f => /^[a-z0-9]{1,16}\.enc$/.test(f)); } catch (e) { return false; }
    const found = [];
    for (const f of names) {
      try { const g = decrypt(fs.readFileSync(path.join(gamesDir, f), 'utf8')); if (g && GAME_RE.test(String(g.id))) found.push(toIndex(g)); } catch (e) {}
    }
    if (!found.length) return false;
    index = found;
    try { flushIndex(); } catch (e) {}
    note('index_rebuilt', 'the library index was rebuilt from the saved games');
    return true;
  };

  // The key decides everything that follows: with a key that cannot be read, nothing can be
  // decrypted, and treating that as "the list is corrupt" would move files aside and leave the
  // app thinking it can still save. It is settled before any file is touched.
  let keyOk = true;
  try { getKey(); } catch (e) {
    keyOk = false; degraded = true;
    // Two different dead ends, and the page offers a different way out of each: a key this machine
    // cannot read at all, and a key that belongs to another machine's credential store.
    note(e && e.code === 'key_os_locked' ? 'key_os_locked' : 'key_unreadable', String((e && e.message) || 'the key file could not be read'));
  }
  try {
    if (!keyOk) { /* nothing to read: the library stays as it is on disk */ }
    else if (fs.existsSync(indexFile)) {
      try { index = (decrypt(fs.readFileSync(indexFile, 'utf8')).games || []); }
      catch (e) {
        // The list is only a cache of what is in games/: rebuild it from there, which loses
        // nothing, and fall back to the previous copy of the list only if that finds nothing.
        if (!rebuildIndex()) {
          try { index = (decrypt(fs.readFileSync(indexFile + '.bak', 'utf8')).games || []); note('index_backup', 'the library list was restored from its backup'); }
          catch (_) { try { fs.renameSync(indexFile, indexFile + '.corrupt-' + Date.now()); } catch (_) {} index = []; note('index_unreadable', 'the library list could not be read'); }
        }
      }
      // A migration that failed partway leaves the old file behind and an index that holds only the
      // games that made it. Retrying here is what stops those games from being on disk and invisible
      // for good: the rename-aside only happens when a whole migration succeeds.
      if (fs.existsSync(legacyFile)) migrate();
    } else if (fs.existsSync(legacyFile)) {
      settings = migrate() || {};
    } else rebuildIndex();          // no index at all, but the game files may still be there
  } catch (e) {
    degraded = true; if (!storeCode) note('read_failed', 'the library could not be read, so changes will not be saved');
  }

  // Settings live in their own file. A library written by an older version still carries them
  // inside library.enc, so they are read from there when the separate file is not there yet.
  try {
    if (fs.existsSync(settingsFile)) { const s2 = decrypt(fs.readFileSync(settingsFile, 'utf8')); if (s2 && typeof s2.settings === 'object' && s2.settings) settings = s2.settings; }
  } catch (e) { if (!storeCode) note('settings_unreadable', 'the settings could not be read, so the saved preferences were left at their defaults'); }

  // A restore writes every game file and then one index. Killed in between, those files are on disk
  // and the list has never heard of them: present, invisible, and never shown again. The index is
  // only a cache of what is in games/, which is the order the rest of this file already trusts, so
  // the missing ones are added back rather than the files being thrown away. Writing the index first
  // would be the other repair, and it would advertise games that were never written.
  const adoptOrphans = () => {
    let names = [];
    try { names = fs.readdirSync(gamesDir).filter(f => /^[a-z0-9]{1,16}\.enc$/.test(f)); } catch (e) { return; }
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
    try { flushIndex(); } catch (e) {}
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
    try { flushIndex(); } catch (e) {}
    if (!storeCode) note('pruned', gone + ' row(s) in the list had no game file and were removed', gone);
  };
  if (keyOk) { adoptOrphans(); pruneMissing(); }

  // A game is spread into other objects all over the page (the card, the index, the open game), and
  // a "__proto__" key travels with it: settings were checked for that, games were not. Both are now.
  const okGame = g => g && typeof g.id === 'string' && GAME_RE.test(g.id) && typeof g.pgn === 'string' && g.pgn.length < 300000
    && Array.isArray(g.ev) && g.ev.length < 1000 && !PROTO_RE.test(JSON.stringify(g));
  const readGame = id => {
    if (!GAME_RE.test(String(id))) return null;
    const hit = cache.get(id);
    if (hit) { remember(id, hit); return hit; }
    let g = null;
    try { g = decrypt(fs.readFileSync(gameFile(id), 'utf8')); } catch (e) { return null; }
    if (g && !GAME_RE.test(String(g.id || ''))) return null;
    remember(id, g); return g;
  };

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
    // No cap: a library that quietly drops the oldest game to make room for a new one loses data
    // the user never agreed to lose. Growth is the user's call.
    // The list in memory changes only after the list on disk was written: a failed index write
    // used to leave the app showing a game that was never saved.
    putGame(g) {
      if (!okGame(g)) throw Object.assign(new Error('bad game'), { code: 'bad_game' });
      writeEnc(gameFile(g.id), g);
      const next = [toIndex(g), ...index.filter(x => x.id !== g.id)];
      flushIndex(next);
      index = next;
      remember(g.id, g);
    },
    // A restore used to send one game at a time, and every one of those writes re-encrypted the
    // games already restored. The whole set goes in with one index write; a bad entry rejects the
    // request instead of being dropped silently.
    putGames(list) {
      if (!Array.isArray(list) || list.length > 20000) throw Object.assign(new Error('bad games'), { code: 'bad_game' });
      if (!list.every(okGame)) throw Object.assign(new Error('bad game'), { code: 'bad_game' });
      const seen = new Set();
      list = list.filter(g => { if (seen.has(g.id)) return false; seen.add(g.id); return true; });
      fs.mkdirSync(gamesDir, { recursive: true });
      for (const g of list) writeEnc(gameFile(g.id), g);
      const next = [...list.map(toIndex), ...index.filter(x => !seen.has(x.id))];
      flushIndex(next);
      index = next;
      for (const g of list) remember(g.id, g);
      return list.length;
    },
    // The game file goes first and the list second. The other way round the page was told the game
    // was gone and dropped the row while the file was still on disk, and the next start put it
    // back: a delete that quietly undid itself. A file that cannot be removed now (EPERM/EBUSY from
    // an antivirus or the Windows indexer holding it open) is a failure the caller has to hear
    // about, so the list keeps the game and the page keeps the row.
    delGame(id) {
      if (GAME_RE.test(String(id))) {
        try { fs.unlinkSync(gameFile(id)); }
        catch (e) {
          // Nothing to remove is the outcome that was asked for. Anything else is not.
          if (e.code !== 'ENOENT') throw Object.assign(new Error('the game file could not be removed: ' + (e.code || e.message)), { code: 'delete_failed' });
        }
        // The previous copy is not read by anything (the game file itself is the record), so a
        // stale one left behind costs nothing and is not a reason to fail the delete.
        try { fs.unlinkSync(gameFile(id) + '.bak'); } catch (e) {}
      }
      const next = index.filter(x => x.id !== id);
      flushIndex(next);
      index = next;
      cache.delete(id);
    },
    setSettings(s) {
      // Every rejection here carries code 'bad_settings' so the HTTP layer answers 400: a bare
      // Error fell through to the catch-all and came back as a 500, which reads like the app
      // broke rather than like the caller sent the wrong shape.
      if (!s || typeof s !== 'object' || Array.isArray(s) || JSON.stringify(s).length > 1048576) throw Object.assign(new Error('bad settings'), { code: 'bad_settings' });
      // No prototype keys: settings get spread into objects all over the page, and a
      // "__proto__" key would land on Object.prototype instead of on the settings object.
      if (PROTO_RE.test(JSON.stringify(s))) throw Object.assign(new Error('bad settings'), { code: 'bad_settings' });
      settings = s; writeEnc(settingsFile, { settings });
    },
    // Deleting does not need the key: it removes files. That matters most in the one state where
    // the library cannot be read at all, because clearing it is then the only recovery a user has.
    // The index write is attempted for a healthy store and skipped when the key is unreadable; the
    // next start finds no games and no list, and comes up empty rather than degraded.
    wipe() {
      index = []; cache.clear();
      try { for (const f of fs.readdirSync(gamesDir)) if (/\.enc(\.bak)?$/.test(f)) { try { fs.unlinkSync(path.join(gamesDir, f)); } catch (e) {} } } catch (e) {}
      for (const f of [indexFile, indexFile + '.bak', legacyFile, legacyFile + '.bak', settingsFile]) { try { fs.unlinkSync(f); } catch (e) {} }
      if (!degraded) { try { flushIndex([]); } catch (e) {} }
    },
    // The way out of a library this machine cannot open: put every file that makes it up into a
    // folder beside it, untouched, and start an empty library in the folder itself. Nothing is
    // deleted, so the games are still there if the machine that made them comes back, and the app
    // is usable now instead of refusing to save anything for ever.
    setAside() {
      const to = asideTarget();
      fs.mkdirSync(to, { recursive: true });
      for (const f of [keyFile, keyFile + '.tmp', indexFile, indexFile + '.bak', settingsFile, legacyFile, legacyFile + '.bak']) {
        try { if (fs.existsSync(f)) fs.renameSync(f, path.join(to, path.basename(f))); } catch (e) {}
      }
      try { if (fs.existsSync(gamesDir)) fs.renameSync(gamesDir, path.join(to, 'games')); } catch (e) {}
      key = null; index = []; settings = {}; cache.clear();
      degraded = false; storeErr = null; storeCode = null; storeN = 0;
      getKey();                       // mints a fresh key.bin for the new, empty library
      flushIndex([]);
      pendingAside = null;
      return to;
    },
    // A backup has to carry the whole game, not the index the page loads at startup: the index
    // drops pgn, ev and pm, so a backup built from it restores games with no moves and no analysis.
    // It is handed out one game at a time instead of collected into an array: at 5,000 games the
    // array held every decrypted game at once (about 110MB), the route stringified it into a second
    // copy, and a weak PC felt it. `write` is awaited, so the caller can wait for the socket before
    // the next game is read. The count of games that could not be read comes back at the end.
    async exportEach(write) {
      let n = 0, skipped = 0;
      for (const m of index) {
        const g = readGame(m.id);
        if (!g) { skipped++; continue; }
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
