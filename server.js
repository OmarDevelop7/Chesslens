// ChessLens local server: serves the UI, drives native Stockfish, stores the library (AES-256-GCM),
// and proxies game imports. Bound to 127.0.0.1 only; every API call needs a per-launch secret token.
// The parts live under src/server/: engine/ (Stockfish), store/ (the library on disk),
// net/ (the two allow-listed hosts), http/ (the page, its headers and its policy).
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

/* ---------------- the server itself ---------------- */
const { EnginePool, enginePlan, ABORTED } = require('./src/server/engine/pool.js');
const { makeNet, HTTP_FOR, USER_RE, UP, UA } = require('./src/server/net/upstream.js');
const { serveAsset, MIME } = require('./src/server/http/static.js');
const { secHeaders } = require('./src/server/http/headers.js');
const { buildIndex } = require('./src/server/http/csp.js');
const { safeEq } = require('./src/server/http/auth.js');
const { makeStore } = require('./src/server/store/library-store.js');
const FEN_RE = /^[1-8pnbrqkPNBRQK\/]{15,90} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d{1,3} \d{1,4}$/;
// The library on disk: storage.js, one encrypted file per game plus a small index.
async function start({ root, engine, port = 0, dataDir, protect, version, fetch: fetchImpl }) {
  // The engine boots in the background. The window must never wait for it: a slow engine used
  // to hold the whole app back before the first paint. /api/info answers as soon as the pool is
  // ready, and the page falls back to its in-page engine only if the native one really failed.
  let eng = null, engError = '', booting = null, closed = false;
  // A failed boot used to be cached for the life of the process, so the "try again" button could
  // never succeed: every press replayed the same rejection and the app stayed on the slow engine.
  // The promise is cleared on failure, so the next call is a real attempt. CL_ENGINE_PATH lets a
  // test point a boot at a different binary without restarting the server.
  const bootEngine = () => booting || (booting = (async () => {
    try {
      const exe = process.env.CL_ENGINE_PATH || engine;
      if (!exe) throw new Error('no engine binary is bundled with this build');
      if (!fs.existsSync(exe)) throw new Error('the engine binary is missing from the install');
      const pool = new EnginePool(exe);
      await pool.start();
      if (closed) { pool.close(); return null; }
      eng = pool; engError = '';
    } catch (e) {
      console.error('Engine failed:', e.message);
      engError = e.message || String(e);
      eng = null;
    }
    return eng;
  })().then(v => { if (!v) booting = null; return v; }));
  bootEngine();
  const dd = dataDir || path.join(os.homedir(), '.chesslens');
  const store = makeStore(dd, protect), imp = makeNet(fetchImpl || globalThis.fetch);
  const token = crypto.randomBytes(24).toString('hex');
  // The version the About screen shows comes from the build, not from a constant in the page that
  // said 4.0.0 while the installer said 4.0.2. Electron hands us its own; a bare `node server.js`
  // reads the package.
  let ver = version;
  if (!ver) { try { ver = require('./package.json').version; } catch (e) { ver = ''; } }
  const index = buildIndex(path.join(root, 'index.html'), token, ver);
  const json = (res, code, o) => { secHeaders(res); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  // Read a request body, but never drop the connection on the client: an oversize body is
  // answered with 413 and the rest of it is drained, so the page sees a real status instead
  // of a network error.
  const readBody = (req, max) => new Promise((ok, no) => {
    const chunks = []; let n = 0, over = false;
    req.on('data', c => {
      if (over) return;
      chunks.push(c); n += c.length;
      if (n > max) { over = true; const e = new Error('too large'); e.code = 'too_large'; no(e); }
    });
    // Decode once, at the end: decoding chunk by chunk splits multi-byte UTF-8 characters
    // across reads and turns them into U+FFFD.
    req.on('end', () => { if (!over) ok(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', e => { if (!over) no(e); });
  });
  let actualPort = 0;
  const server = http.createServer(async (req, res) => {
    try {
      const host = (req.headers.host || '').toLowerCase();
      if (host !== `127.0.0.1:${actualPort}` && host !== `localhost:${actualPort}`) { secHeaders(res); res.writeHead(403); return res.end(); }   // DNS-rebinding guard
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/' || u.pathname === '/index.html') {
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Security-Policy': index.csp }); return res.end(index.html);
      }
      if (u.pathname === '/analysis.js') {   // the judgement maths, in a file node's tests can require
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(root, 'analysis.js')));
      }
      // The page's own two scripts. They were inline, which meant the browser compiled 415KB of
      // JavaScript on every single start; as files they are compiled once and cached.
      const PAGE_SCRIPTS = new Set(['/app.js', '/clui.js', '/stats.js', '/openings.js']);
      if (PAGE_SCRIPTS.has(u.pathname)) {
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1))));
      }
      if (u.pathname === '/implib.js') {   // one copy of the import logic, shared by server and page
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(__dirname, 'src', 'server', 'import', 'normalize.js')));
      }
      if (serveAsset(root, u.pathname, res, secHeaders)) return;
      if (!u.pathname.startsWith('/api/')) { secHeaders(res); res.writeHead(404); return res.end('Not found'); }
      const sfs = req.headers['sec-fetch-site'];
      if ((sfs && sfs !== 'same-origin' && sfs !== 'none') || (req.headers.origin && req.headers.origin !== `http://${host}`)) return json(res, 403, { error: 'forbidden' });
      if (!safeEq(req.headers['x-cl-token'] || '', token)) return json(res, 401, { error: 'unauthorized' });
      const P = u.pathname, M = req.method;
      if (P === '/api/info' && M === 'GET') { await bootEngine(); return eng
        ? json(res, 200, { name: eng.name, threads: eng.threads, hash: eng.hash, pool: eng.size, cores: eng.cores, secure: !!protect })
        : json(res, 503, { error: 'engine_failed', message: engError || 'the engine is not running' }); }
      if (P === '/api/analyze' && M === 'POST') {
        await bootEngine();
        if (!eng) return json(res, 503, { error: 'no engine' });
        const j = JSON.parse(await readBody(req, 2000)); if (!FEN_RE.test(String(j.fen))) return json(res, 400, { error: 'bad fen' });
        const depth = Math.max(1, Math.min(parseInt(j.depth, 10) || 18, 30));
        const movetime = Math.max(0, Math.min(parseInt(j.movetime, 10) || 0, 15000));
        // The renderer sends searchmoves as a UCI string ("e2e4"), so accepting only an array
        // dropped it silently: every played-move score came back as the position's best score,
        // and a move that walks into mate then reads as no loss at all.
        const raw = Array.isArray(j.searchmoves) ? j.searchmoves : (typeof j.searchmoves === 'string' && j.searchmoves.trim() ? j.searchmoves.trim().split(/\s+/) : []);
        const sm = raw.filter(m => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)).slice(0, 64);
        try { return json(res, 200, await eng.analyze(j.fen, depth, movetime, sm.length ? sm : undefined)); }
        catch (e) { return json(res, e.code === 'aborted' ? 409 : 500, { error: e.code === 'aborted' ? 'aborted' : 'engine' }); }
      }
      if (P === '/api/stop' && M === 'POST') { if (eng) await eng.stop(); return json(res, 200, { ok: 1 }); }
      // The page has to be able to say when the library was recovered, moved aside or is read-only:
      // an empty list with no explanation reads as "my games are gone".
      if (P === '/api/store' && M === 'GET') {
        const out = store.index();
        out.notice = store.code() ? { code: store.code(), n: store.count() } : null;
        out.writable = store.writable();
        return json(res, 200, out);
      }
      if (P === '/api/export' && M === 'GET') return json(res, 200, store.exportAll());
      if (P === '/api/game' && M === 'GET') {
        const id = u.searchParams.get('id') || '';
        if (!/^[a-z0-9]{1,16}$/.test(id)) return json(res, 400, { error: 'bad id' });
        const g = store.game(id);
        return g ? json(res, 200, g) : json(res, 404, { error: 'not found' });
      }
      if (P === '/api/game' && M === 'PUT') { store.putGame(JSON.parse(await readBody(req, 600000))); return json(res, 200, { ok: 1 }); }
      if (P === '/api/game' && M === 'DELETE') { const id = u.searchParams.get('id') || ''; if (!/^[a-z0-9]{1,16}$/.test(id)) return json(res, 400, { error: 'bad id' }); store.delGame(id); return json(res, 200, { ok: 1 }); }
      if (P === '/api/games' && M === 'PUT') { const n = store.putGames(JSON.parse(await readBody(req, 24000000))); return json(res, 200, { ok: 1, n }); }
      // Settings carry the account cards, and a chess.com avatar alone can be 120KB of base64:
      // two accounts plus the rest came close to the old 320KB cap, and a settings save that
      // starts failing is silent. The cap is 1MB, which is still a cap.
      if (P === '/api/settings' && M === 'PUT') { store.setSettings(JSON.parse(await readBody(req, 1048576))); return json(res, 200, { ok: 1 }); }
      if (P === '/api/wipe' && M === 'POST') { store.wipe(); return json(res, 200, { ok: 1 }); }
      if ((P === '/api/import' || P === '/api/account') && M === 'GET') {
        const site = u.searchParams.get('site'), user = u.searchParams.get('user') || '';
        if (!USER_RE.test(user) || (site !== 'c' && site !== 'l')) return json(res, 400, { error: 'bad_request' });
        try {
          if (P === '/api/account') return json(res, 200, site === 'c' ? await imp.accountChesscom(user) : await imp.accountLichess(user));
          return json(res, 200, site === 'c' ? await imp.importChesscom(user, u.searchParams.get('page')) : await imp.importLichess(user, u.searchParams.get('before')));
        } catch (e) { const code = e.code || 'upstream'; return json(res, HTTP_FOR[code] || 502, { error: code, detail: String(e.message).slice(0, 80) }); }
      }
      return json(res, 404, { error: 'not found' });
    } catch (e) {
      try {
        if (e && e.code === 'too_large') { res.setHeader('Connection', 'close'); return json(res, 413, { error: 'too_large' }); }
        if (e instanceof SyntaxError) return json(res, 400, { error: 'bad json' });
        if (e && (e.code === 'bad_settings' || e.code === 'bad_game')) return json(res, 400, { error: e.code });
        json(res, 500, { error: String(e.message).slice(0, 80) });
      } catch (_) {}
    }
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  actualPort = server.address().port;
  return { port: actualPort, token, get engine() { return eng; }, engineReady: booting, store, close() { closed = true; server.close(); if (eng) eng.close(); } };
}
module.exports = { start, makeStore, EnginePool, enginePlan };

if (require.main === module) {   // standalone: node server.js [engine-path]
  const exe = process.argv[2] || process.env.ENGINE_PATH;
  start({ root: path.join(__dirname, 'app'), engine: exe, port: +process.env.PORT || 8765, dataDir: process.env.CL_DATA })
    .then(async s => console.log(`ChessLens: http://127.0.0.1:${s.port}/index.html  engine=${(await s.engineReady) ? s.engine.name : 'none'}`));
}
