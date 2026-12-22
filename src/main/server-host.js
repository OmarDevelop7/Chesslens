'use strict';
/* F07: the utility process that owns the server, the store and the engine pool. It is started by
 * src/main/host.js and talked to over the message port; nothing here touches a window.
 *
 * The one thing it cannot do for itself is open the library key: a utility process gets `net` and
 * `systemPreferences` from Electron, not `safeStorage`. So the key is resolved through main, once,
 * before the store exists - see resolveKey in src/server/store/crypto.js. */
const path = require('path');

const { start } = require('../server/index.js');
const { makeRemoteFetch } = require('./remote-fetch.js');
const { resolveKey } = require('../server/store/crypto.js');

const [engine, dataDir, root, version] = process.argv.slice(2);
const parent = process.parentPort;

let nextId = 1;
const waiting = new Map();
let srv = null;

// A message with no reply: used to stop a request that is already running in main.
function post(type, data) {
  parent.postMessage({ type, id: 0, data });
}

function ask(type, data) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    parent.postMessage({ type, id, data });
  });
}

function shutdown(code) {
  try {
    if (srv) srv.close();
  } catch (_) {
    /* nothing left to close */
  }
  process.exit(code);
}

parent.on('message', ev => {
  const m = ev && ev.data !== undefined ? ev.data : ev;
  if (!m) return;
  if (m.type === 'shutdown') {
    shutdown(0);
    return;
  }
  const w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  if (m.ok) w.resolve(m.data);
  else w.reject(Object.assign(new Error(m.error || 'the main process refused'), { code: m.code }));
});

(async () => {
  try {
    // A machine with no credential store still runs: the key is written raw, exactly as it is today
    // when safeStorage is not available. Asking first keeps that decision in one place.
    const store = await ask('key-store', null);
    const io = store ? { seal: pt => ask('seal', pt), unlock: ct => ask('unlock', ct) } : null;
    const key = await resolveKey(path.join(dataDir, 'key.bin'), io);
    srv = await start({
      root,
      engine,
      dataDir,
      key,
      version,
      // The request itself is made in the main process: on Windows the utility process does not
      // share main's network context, and every upstream came back net::ERR_FAILED from here.
      fetch: makeRemoteFetch(ask, post)
    });
    parent.postMessage({ type: 'ready', port: srv.port, token: srv.token });
  } catch (e) {
    // Main turns this into the same error box a failed start has always produced. The code travels
    // with it so key_os_locked can still be told apart from a port that could not be taken.
    parent.postMessage({ type: 'failed', message: (e && e.message) || String(e), code: (e && e.code) || '' });
    shutdown(1);
  }
})();

process.on('SIGTERM', () => shutdown(0));
