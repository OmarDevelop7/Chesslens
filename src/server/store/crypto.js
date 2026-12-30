'use strict';
/* The encryption primitives, as pure functions over a key: load it, seal an object, open one.
 *
 * They deliberately do not own the key. The store keeps its key in a closure and reads it on first
 * use, and that lazy read is what decides between "first run, mint a key", "the key is there but
 * unreadable, refuse and touch nothing" and "the key is fine". Keeping the primitives keyless means
 * two stores in one process still get their own keys, and the policy stays where it is.
 */
const fs = require('fs'),
  crypto = require('crypto');

// The additional authenticated data binds a ciphertext to what it is for. v1 is one constant for
// every file, so a ciphertext is not tied to the file it lives in; v2 names the kind and the id.
// F10: both are READ (v2 first, then v1, so a file written by a future build is never unreadable),
// and v1 is what this release WRITES.
//
// THIS IS A DECISION, NOT AN OVERSIGHT. v1 writes are kept on purpose, and the next person to open
// this file should not "finish the migration" without reading the rest of this comment.
//
// What v2 would buy: a ciphertext tied to its kind and its id, so a game file could not be read as
// the settings file, or as a different game's file, even with the key.
//
// What it would cost: a library written with v2 could not be opened by any build that only knows
// v1 - which is every build that has shipped. Someone who installs a new version, then goes back to
// the one that worked for them, would find their whole library unreadable. For an app handed to
// strangers who can install and uninstall it whenever they like, that is the wrong trade: the risk
// it removes is small and the way it fails is total.
//
// What it leaves open, named so it is not discovered later as a surprise:
// - A sealed file is bound to its library only by the key, not by the tag. A games/<id>.enc copied
//   from another library is refused because that library's key is different, not because the AAD
//   says so.
// - THE IDENTITY CHECK IS AT THE APPLICATION LEVEL, NOT INSIDE AES-256-GCM. GCM authenticates that
//   a ciphertext was produced with this key and these AAD bytes; it does not know what game or what
//   file it is looking at. The binding to a particular record is readGame checking that the record's
//   id is the id that was asked for (library-store.js) - an ordinary comparison after the decrypt,
//   in the app, not a property of the cipher. Anyone reading this must not think the tag is doing
//   work it is not doing.
// - Nothing separates one kind of file from another at the tag level either, so what stops a
//   settings file being read as a game is the shape of what comes back, not the cipher.
// If v2 writes ever ship, they ship together with a reader that accepts both and a way back that
// does not depend on the user keeping an older build.
const AAD = Buffer.from('chesslens-v1');
const AAD_WRITE = AAD; // <- the one line that changes when v2 writes ship
const aadV2 = (kind, id) => Buffer.from(`chesslens-v2|${kind}|${id}`);
const KEY_BYTES = 32,
  IV_BYTES = 12,
  MODE_PRIVATE = 0o600;

// A missing key file means "first run" and we mint one. Any other read error (EACCES, EBUSY, a
// locked handle) means the key is there and we simply cannot see it: minting a new key over it
// would make the existing library permanently unreadable, so we refuse instead.
//
// The file says how it is stored, which it did not before:
//
//   {"v":2,"form":"raw","key":"<base64 of the 32 bytes>"}
//   {"v":2,"form":"os","key":"<base64 of what the OS credential store returned>"}
//
// Before the marker the file was bare bytes and nothing recorded which of the two it was. The
// store read it back with whatever the machine offered on that launch, so a folder that moved to a
// machine with a different answer - a Linux desktop where the keyring turns up later, a library
// copied to another computer - was refused as key_unreadable, with no way out but deleting it.
function readKeyFile(raw) {
  const txt = raw.toString('utf8').trim();
  if (!txt.startsWith('{"v":2,"form":"')) return null;
  let j;
  try {
    j = JSON.parse(txt);
  } catch (e) {
    return null;
  }
  if (!j || j.v !== 2 || (j.form !== 'os' && j.form !== 'raw') || typeof j.key !== 'string') return null;
  const bytes = Buffer.from(j.key, 'base64');
  return bytes.length ? { form: j.form, bytes } : null;
}

const keyBytes = b => {
  if (!b || b.length !== KEY_BYTES) throw Object.assign(new Error('the key file is not a valid key'), { code: 'key_unreadable' });
  return b;
};

// The key is here and readable in principle, but only the system credential store can unlock it and
// this machine will not: a different computer, or a desktop session with no keyring. It is its own
// code because the way out is different: nothing is corrupt, the file simply belongs to a machine
// this is not.
const osLocked = why =>
  Object.assign(new Error('the key file is protected by the system credential store and cannot be opened here (' + why + ')'), { code: 'key_os_locked' });

// What is on disk, and nothing about what to do with it: both the synchronous path below and the
// asynchronous one the host uses read the file through this, so they cannot disagree about what a
// key file means.
function readKeyState(keyFile) {
  let raw;
  try {
    raw = fs.readFileSync(keyFile);
  } catch (e) {
    if (e.code === 'ENOENT') return { kind: 'missing' };
    throw Object.assign(new Error('the key file could not be read (' + e.code + ')'), { code: 'key_unreadable' });
  }
  const marked = readKeyFile(raw);
  if (marked) return { kind: marked.form, bytes: marked.bytes, raw };
  return { kind: 'legacy', raw };
}

function writeFreshKey(keyFile, body) {
  const tmp = keyFile + '.tmp';
  fs.writeFileSync(tmp, body, { mode: MODE_PRIVATE });
  fs.renameSync(tmp, keyFile);
}

// What the key file turned out to be, and what happened when it was looked at. The store does not
// need this to open the library - it is for the two places a person and a maintainer look: the
// settings screen, and the log. It carries no key material, only these words.
//
// The two raw states are deliberately distinct. "No credential store on this machine" is the normal
// condition of a machine without a keyring, and there is nothing to fix. "A credential store is
// here and the migration failed" is a fault that can be fixed, and a fixable fault must not read
// like a normal condition in a log or on a screen.
const KEY_STATE = { form: '', migration: '', created: false };

/** What the key file is, and what happened to it when it was opened. No key material. */
function keyProtection() {
  return { form: KEY_STATE.form, migration: KEY_STATE.migration, created: KEY_STATE.created };
}

// A migration that dies between writing the temporary file and renaming it leaves that file behind.
// It is never read - the real key file is the only one this module opens - but it must not sit
// there for ever, and a later launch has to open a working library without it. Best effort: a
// temporary file that cannot be removed is not a reason to refuse the key that just opened.
function clearStaleTmp(keyFile) {
  try {
    fs.unlinkSync(keyFile + '.tmp');
  } catch (e) {
    /* nothing was there, or it cannot be removed: neither changes the key */
  }
}

// Rewriting the key file in place, for the one case where its contents change without the key
// changing. A temporary file in the same folder, on the same filesystem - so the rename is a real
// atomic replace, not a copy - flushed to the disk, then renamed over the old one. The old file is
// never removed first: a rename either lands whole or leaves the old file exactly as it was, which
// is what keeps the library open if anything here fails.
//
// Returns what happened, in words a log can carry: 'ok', 'write-failed' or 'rename-failed'.
function rewriteKey(keyFile, body) {
  const tmp = keyFile + '.tmp';
  let fd;
  try {
    fd = fs.openSync(tmp, 'w', MODE_PRIVATE);
    fs.writeFileSync(fd, body);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
  } catch (e) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch (x) {
        /* the handle went with the failure */
      }
    }
    clearStaleTmp(keyFile);
    return 'write-failed';
  }
  try {
    fs.renameSync(tmp, keyFile);
    return 'ok';
  } catch (e) {
    // The rename is the commit. It failed, so the old key file is still the one that opens the
    // library and the temporary file is cleaned up rather than left as a second candidate.
    clearStaleTmp(keyFile);
    return 'rename-failed';
  }
}

// A library made on a machine with no credential store keeps its key in the clear on disk. When one
// turns up - the keyring starts, the folder moves to a machine that has one - the same 32 bytes can
// be sealed and the file rewritten. Nothing about the games changes, because the key does not.
//
// Best-effort by design: every failure leaves the raw file exactly as it was and the library keeps
// opening. What it must not do is stay silent - the result is recorded in KEY_STATE, and the server
// writes the ones that are faults to the log.
function sealAndRewrite(keyFile, sealed) {
  if (!sealed || !sealed.length) return 'seal-failed';
  const r = rewriteKey(keyFile, JSON.stringify({ v: 2, form: 'os', key: Buffer.from(sealed).toString('base64') }));
  if (r === 'ok') {
    KEY_STATE.form = 'os';
    KEY_STATE.migration = 'migrated';
  }
  return r;
}

function migrateRawKey(keyFile, bytes, protect) {
  if (!protect || typeof protect.enc !== 'function' || typeof protect.dec !== 'function') {
    KEY_STATE.migration = 'no-store';
    return 'no-store';
  }
  let sealed;
  try {
    sealed = protect.enc(bytes);
  } catch (e) {
    KEY_STATE.migration = 'seal-failed';
    return 'seal-failed';
  }
  // Only a blob this store can open again is written: a seal that cannot be undone would lock the
  // library on the next launch.
  try {
    const back = protect.dec(sealed);
    if (!back || back.length !== KEY_BYTES || !back.equals(bytes)) {
      KEY_STATE.migration = 'verify-failed';
      return 'verify-failed';
    }
  } catch (e) {
    KEY_STATE.migration = 'verify-failed';
    return 'verify-failed';
  }
  const r = sealAndRewrite(keyFile, sealed);
  if (r !== 'ok') KEY_STATE.migration = r;
  return r;
}

async function migrateRawKeyAsync(keyFile, bytes, io) {
  if (!io || typeof io.seal !== 'function') {
    KEY_STATE.migration = 'no-store';
    return 'no-store';
  }
  let sealed;
  try {
    sealed = await io.seal(bytes);
  } catch (e) {
    KEY_STATE.migration = 'seal-failed';
    return 'seal-failed';
  }
  if (typeof io.unlock === 'function') {
    try {
      const back = Buffer.from(await io.unlock(sealed));
      if (!back.equals(bytes)) {
        KEY_STATE.migration = 'verify-failed';
        return 'verify-failed';
      }
    } catch (e) {
      KEY_STATE.migration = 'verify-failed';
      return 'verify-failed';
    }
  }
  const r = sealAndRewrite(keyFile, sealed);
  if (r !== 'ok') KEY_STATE.migration = r;
  return r;
}

function loadKey(keyFile, protect) {
  KEY_STATE.form = '';
  KEY_STATE.migration = '';
  KEY_STATE.created = false;
  let raw;
  try {
    raw = fs.readFileSync(keyFile);
  } catch (e) {
    if (e.code !== 'ENOENT') throw Object.assign(new Error('the key file could not be read (' + e.code + ')'), { code: 'key_unreadable' });
    const fresh = crypto.randomBytes(KEY_BYTES);
    // Written to a temporary file and renamed into place. A torn write here is the one unrecoverable
    // state this app has: the key would be half a key, every game would be undecryptable, and there
    // is nothing in the UI that could mend it. A rename either lands whole or leaves the old file.
    const body = protect
      ? JSON.stringify({ v: 2, form: 'os', key: protect.enc(fresh).toString('base64') })
      : JSON.stringify({ v: 2, form: 'raw', key: fresh.toString('base64') });
    const tmp = keyFile + '.tmp';
    fs.writeFileSync(tmp, body, { mode: MODE_PRIVATE });
    fs.renameSync(tmp, keyFile);
    KEY_STATE.form = protect ? 'os' : 'raw';
    // A library created on a machine with no credential store: the one moment the warning about an
    // unprotected key is worth showing unprompted, because it is the moment the choice is made.
    KEY_STATE.created = !protect;
    if (!protect) KEY_STATE.migration = 'no-store';
    return fresh;
  }
  clearStaleTmp(keyFile);
  const marked = readKeyFile(raw);
  if (marked) {
    if (marked.form === 'raw') {
      const bytes = keyBytes(marked.bytes);
      // The keyring turned up after this library was made: seal the same key and rewrite the file,
      // so the key stops sitting on the disk in the clear. The key itself is returned either way -
      // a migration that failed is not a library that cannot open.
      KEY_STATE.form = 'raw';
      migrateRawKey(keyFile, bytes, protect);
      return bytes;
    }
    KEY_STATE.form = 'os';
    if (!protect) throw osLocked('there is no credential store on this machine');
    let out;
    try {
      out = protect.dec(marked.bytes);
    } catch (e) {
      throw osLocked('the credential store refused it');
    }
    return keyBytes(out);
  }
  // A file written before the marker: either the bare key or the OS blob, and the only way to tell
  // is to try both. A raw key on a machine that now offers a credential store used to be handed to
  // it and refused; it opens here, and it is left exactly as it is rather than rewritten.
  if (protect) {
    try {
      const k = protect.dec(raw);
      if (k && k.length === KEY_BYTES) return k;
    } catch (e) {}
  }
  // A bare key from before the marker is left exactly as it is: the file does not say which store
  // holds it, and rewriting it would take the one thing that made it portable - it opens on any
  // machine. The migration is for a file that says, in as many words, that its key is raw.
  if (raw.length === KEY_BYTES) return raw;
  throw Object.assign(new Error('the key file is not a valid key'), { code: 'key_unreadable' });
}

// The same policy as loadKey, for the one caller that cannot call it synchronously: the utility
// process that owns the store in a packaged build. A utility process gets `net` and
// `systemPreferences` from Electron, not `safeStorage`, so the credential store is reached over the
// message port instead: `io.unlock` hands main a blob and gets the key back, `io.seal` hands it a
// fresh key and gets the blob to write. Two calls at startup and nothing after them.
//
// Failure is the same failure as a key that cannot be read: key_os_locked, read-only, never a
// plaintext fallback and never a fresh key written over an existing library.
async function resolveKey(keyFile, io) {
  KEY_STATE.form = '';
  KEY_STATE.migration = '';
  KEY_STATE.created = false;
  const st = readKeyState(keyFile);
  if (st.kind === 'missing') {
    const fresh = crypto.randomBytes(KEY_BYTES);
    if (!io || !io.seal) {
      writeFreshKey(keyFile, JSON.stringify({ v: 2, form: 'raw', key: fresh.toString('base64') }));
      KEY_STATE.form = 'raw';
      KEY_STATE.created = true;
      KEY_STATE.migration = 'no-store';
      return fresh;
    }
    let sealed;
    try {
      sealed = await io.seal(fresh);
    } catch (e) {
      throw osLocked('the credential store refused it');
    }
    writeFreshKey(keyFile, JSON.stringify({ v: 2, form: 'os', key: Buffer.from(sealed).toString('base64') }));
    KEY_STATE.form = 'os';
    return fresh;
  }
  if (st.kind === 'raw') {
    const bytes = keyBytes(st.bytes);
    KEY_STATE.form = 'raw';
    await migrateRawKeyAsync(keyFile, bytes, io);
    return bytes;
  }
  if (st.kind === 'os') {
    KEY_STATE.form = 'os';
    if (!io || !io.unlock) throw osLocked('there is no credential store on this machine');
    let out;
    try {
      out = await io.unlock(st.bytes);
    } catch (e) {
      throw osLocked('the credential store refused it');
    }
    return keyBytes(out && Buffer.from(out));
  }
  // A file written before the marker: either the bare key or the OS blob, and the only way to tell
  // is to try both, exactly as loadKey does.
  if (io && io.unlock) {
    try {
      const k = await io.unlock(st.raw);
      if (k && Buffer.from(k).length === KEY_BYTES) return Buffer.from(k);
    } catch (e) {}
  }
  if (st.raw.length === KEY_BYTES) return st.raw;
  throw Object.assign(new Error('the key file is not a valid key'), { code: 'key_unreadable' });
}

function seal(key, obj, aad) {
  const iv = crypto.randomBytes(IV_BYTES),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(aad || AAD_WRITE);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') });
}

// Open a sealed file with any of the additional-data values that could have written it. The caller
// passes what it knows - v2 with this file's kind and id, and v1 - and the first that authenticates
// wins. A file that only opens under v1 is simply a file from an older build; it still opens.
function open(key, txt, aads) {
  const j = JSON.parse(txt);
  const tries = Array.isArray(aads) && aads.length ? aads : [AAD_WRITE];
  let last;
  for (const aad of tries) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(j.iv, 'base64'));
      d.setAAD(aad);
      d.setAuthTag(Buffer.from(j.tag, 'base64'));
      return JSON.parse(Buffer.concat([d.update(Buffer.from(j.ct, 'base64')), d.final()]).toString('utf8'));
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

module.exports = { loadKey, resolveKey, readKeyState, keyProtection, seal, open, AAD, AAD_WRITE, aadV2, readKeyFile };
