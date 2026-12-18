'use strict';
/* The encryption primitives, as pure functions over a key: load it, seal an object, open one.
 *
 * They deliberately do not own the key. The store keeps its key in a closure and reads it on first
 * use, and that lazy read is what decides between "first run, mint a key", "the key is there but
 * unreadable, refuse and touch nothing" and "the key is fine". Keeping the primitives keyless means
 * two stores in one process still get their own keys, and the policy stays where it is.
 */
const fs = require('fs'), crypto = require('crypto');

const AAD = Buffer.from('chesslens-v1');
const KEY_BYTES = 32, IV_BYTES = 12, MODE_PRIVATE = 0o600;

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
  try { j = JSON.parse(txt); } catch (e) { return null; }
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
const osLocked = why => Object.assign(new Error('the key file is protected by the system credential store and cannot be opened here (' + why + ')'), { code: 'key_os_locked' });

function loadKey(keyFile, protect) {
  let raw;
  try { raw = fs.readFileSync(keyFile); }
  catch (e) {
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
    return fresh;
  }
  const marked = readKeyFile(raw);
  if (marked) {
    if (marked.form === 'raw') return keyBytes(marked.bytes);
    if (!protect) throw osLocked('there is no credential store on this machine');
    let out;
    try { out = protect.dec(marked.bytes); } catch (e) { throw osLocked('the credential store refused it'); }
    return keyBytes(out);
  }
  // A file written before the marker: either the bare key or the OS blob, and the only way to tell
  // is to try both. A raw key on a machine that now offers a credential store used to be handed to
  // it and refused; it opens here, and it is left exactly as it is rather than rewritten.
  if (protect) {
    try { const k = protect.dec(raw); if (k && k.length === KEY_BYTES) return k; } catch (e) {}
  }
  if (raw.length === KEY_BYTES) return raw;
  throw Object.assign(new Error('the key file is not a valid key'), { code: 'key_unreadable' });
}

function seal(key, obj) {
  const iv = crypto.randomBytes(IV_BYTES), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(AAD);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') });
}

function open(key, txt) {
  const j = JSON.parse(txt), d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(j.iv, 'base64')); d.setAAD(AAD); d.setAuthTag(Buffer.from(j.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(j.ct, 'base64')), d.final()]).toString('utf8'));
}

module.exports = { loadKey, seal, open, AAD, readKeyFile };
