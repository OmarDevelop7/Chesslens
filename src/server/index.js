'use strict';
// ChessLens local server: serves the UI, drives native Stockfish, stores the library (AES-256-GCM),
// and proxies game imports. Bound to 127.0.0.1 only; every API call needs a per-launch secret token.
// The parts live under src/server/: engine/ (Stockfish), store/ (the library on disk),
// net/ (the two allow-listed hosts), http/ (the page, its headers, its policy and the router),
// routes/ (one file per group of endpoints).
const http = require('http'),
  fs = require('fs'),
  os = require('os'),
  path = require('path'),
  crypto = require('crypto');

const { EnginePool, enginePlan, ABORTED } = require('./engine/pool.js');
const { makeNet, HTTP_FOR, USER_RE, UP, UA } = require('./net/upstream.js');
const { buildIndex } = require('./http/csp.js');
const { createRouter } = require('./http/router.js');
const { makeStore } = require('./store/library-store.js');

async function start({ root, engine, port = 0, dataDir, protect, key, version, fetch: fetchImpl }) {
  // The engine boots in the background. The window must never wait for it: a slow engine used
  // to hold the whole app back before the first paint. /api/info answers as soon as the pool is
  // ready, and the page falls back to its in-page engine only if the native one really failed.
  const dd = dataDir || path.join(os.homedir(), '.chesslens');
  const log = require('./log.js').makeLog(dd),
    store = makeStore(dd, protect, key),
    imp = makeNet(fetchImpl || globalThis.fetch, version),
    // The two places a failure's text can carry a person's name; redact() turns each into a token.
    redactRoots = [[dd, '<data>'], [process.resourcesPath || '', '<install>']],
    redact = require('./redact.js').redact;
  let eng = null,
    engError = '',
    booting = null,
    closed = false;
  // The Light switch is the user's, not the machine's: it is read before the pool boots and again
  // on every boot, so a change takes effect on the next analysis without restarting the app.
  const lightNow = () => !!(store.index().settings || {}).light;
  // F08: the stored profile, read at the same moments as the Light switch, so a change takes
  // effect on the next analysis instead of on the next launch.
  const profileNow = () => (store.index().settings || {}).engineProfile;
  // A failed boot used to be cached for the life of the process, so the "try again" button could
  // never succeed: every press replayed the same rejection and the app stayed on the slow engine.
  // The promise is cleared on failure, so the next call is a real attempt. CL_ENGINE_PATH lets a
  // test point a boot at a different binary without restarting the server.
  const bootEngine = () =>
    booting ||
    (booting = (async () => {
      try {
        const exe = process.env.CL_ENGINE_PATH || engine;
        if (!exe) throw new Error('no engine binary is bundled with this build');
        if (!fs.existsSync(exe)) throw new Error('the engine binary is missing from the install');
        const pool = new EnginePool(exe, { light: lightNow(), profile: profileNow() });
        await pool.start();
        if (closed) {
          pool.close();
          return null;
        }
        eng = pool;
        engError = '';
        // What actually started, in the log: a support question about the engine begins here.
        log.note('engine up: ' + pool.name + ' · ' + pool.size + ' proc · ' + pool.threads + ' threads · ' + pool.hash + 'MB');
      } catch (e) {
        // The reason a packaged app could not give anyone: a Windows build has no console, so a
        // failure that only reached console.error was lost. It goes to the app's own log now, with
        // the machine's paths taken out, and the same redacted line is what /api/info hands the page
        // to show under the notice.
        const why = redact((e && (e.message || e)) || 'the engine did not start', redactRoots);
        console.error('Engine failed:', why);
        if (log) log.note('engine boot failed: ' + why);
        engError = why;
        eng = null;
      }
      return eng;
    })().then(v => {
      if (!v) booting = null;
      return v;
    }));
  bootEngine();
  const token = crypto.randomBytes(24).toString('hex');
  // The version the About screen shows comes from the build, not from a constant in the page that
  // said 4.0.0 while the installer said 4.0.2. Electron hands us its own; a bare `node server.js`
  // reads the package.
  let ver = version;
  if (!ver) {
    try {
      ver = require('../../package.json').version;
    } catch (e) {
      ver = '';
    }
  }
  const index = buildIndex(path.join(root, 'index.html'), token, ver);
  let actualPort = 0;
  const ctx = {
    root,
    token,
    index,
    store,
    imp,
    log,
    bootEngine,
    port: () => actualPort,
    engine: () => eng,
    engineError: () => engError,
    secure: () => !!protect,
    // What the key file is, and what happened to it when it was opened. Read by /api/info so the
    // settings screen can say which protection this library has, and written to the log below so a
    // migration that failed is a line a maintainer can find rather than a silence.
    keyState: () => require('./store/crypto.js').keyProtection()
  };
  // The two raw states are not the same thing and are not logged the same way. "no-store" is the
  // normal condition of a machine without a keyring: one line, once, at startup, and nothing else.
  // A credential store that was there and did not take the key is a fault - a fixable one - so it
  // is logged as a warning with the reason. No key material reaches this line: keyState() carries
  // words, never bytes.
  {
    const ks = ctx.keyState();
    if (ks.migration === 'no-store') log.note('key: raw storage, no credential store on this machine');
    else if (ks.migration === 'migrated') log.note('key: raw key sealed with the system credential store');
    else if (ks.migration) log.note('key: WARN a credential store is present and the key was not sealed (' + ks.migration + ')');
  }
  const server = http.createServer(createRouter(ctx));
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  actualPort = server.address().port;
  return {
    port: actualPort,
    token,
    get engine() {
      return eng;
    },
    engineReady: booting,
    store,
    close() {
      closed = true;
      server.close();
      if (eng) eng.close();
    }
  };
}

module.exports = { start, makeStore, EnginePool, enginePlan };

if (require.main === module) {
  // standalone: node src/server/index.js [engine-path]
  const exe = process.argv[2] || process.env.ENGINE_PATH;
  start({ root: path.join(__dirname, '..', '..', 'app'), engine: exe, port: +process.env.PORT || 8765, dataDir: process.env.CL_DATA })
    // The browser has no way to add the header the app's own session adds (F03), so the URL it is
    // given carries the token once: the server trades it for an HttpOnly cookie and redirects to the
    // clean address. It is printed to this terminal, not to a served page, and never appears in the
    // page itself.
    .then(async s => console.log(`ChessLens: http://127.0.0.1:${s.port}/?t=${s.token}  engine=${(await s.engineReady) ? s.engine.name : 'none'}`));
}
