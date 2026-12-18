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
function loadKey(keyFile, protect) {
  let raw;
  try { raw = fs.readFileSync(keyFile); }
  catch (e) {
    if (e.code !== 'ENOENT') throw Object.assign(new Error('the key file could not be read (' + e.code + ')'), { code: 'key_unreadable' });
    const fresh = crypto.randomBytes(KEY_BYTES);
    // Written to a temporary file and renamed into place. A torn write here is the one unrecoverable
    // state this app has: the key would be half a key, every game would be undecryptable, and there
    // is nothing in the UI that could mend it. A rename either lands whole or leaves the old file.
    const tmp = keyFile + '.tmp';
    fs.writeFileSync(tmp, protect ? protect.enc(fresh) : fresh, { mode: MODE_PRIVATE });
    fs.renameSync(tmp, keyFile);
    return fresh;
  }
  const k = protect ? protect.dec(raw) : raw;
  if (!k || k.length !== KEY_BYTES) throw Object.assign(new Error('the key file is not a valid key'), { code: 'key_unreadable' });
  return k;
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

module.exports = { loadKey, seal, open, AAD };
