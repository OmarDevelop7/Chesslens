// ChessLens local server — serves the UI, drives native Stockfish, stores the library (AES-256-GCM),
// and proxies game imports. Bound to 127.0.0.1 only; every API call needs a per-launch secret token.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn } = require('child_process'), readline = require('readline');

const UP = { chesscom: process.env.CL_UP_CHESSCOM || 'https://api.chess.com', lichess: process.env.CL_UP_LICHESS || 'https://lichess.org' };
const UA = 'Mozilla/5.0 (compatible; ChessLens/2.0; +https://github.com)';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

/* ---------------- native engine ---------------- */
const ABORTED = () => Object.assign(new Error('aborted'), { code: 'aborted' });
// Stockfish 19 is a 100MB binary: a cold start (first launch, cold page cache, an antivirus
// reading the file) can take 7s or more before it answers uci. A 5s budget here is what made
// some launches report "engine did not answer uci" and analyse at depth 12 instead of 20. The
// budget is generous now, and nothing waits on it except the engine itself.
const INIT_TIMEOUT_MS = Number(process.env.CL_INIT_TIMEOUT_MS) || 30000;
class Engine {
  constructor(exe, threads, hash) {
    this.proc = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.waiters = []; this.name = 'Stockfish'; this.queue = Promise.resolve(); this.pending = 0; this.gen = 0;
    this.rl = readline.createInterface({ input: this.proc.stdout });
    this.rl.on('line', l => { if (l.startsWith('id name')) this.name = l.slice(8).trim(); this.waiters.slice().forEach(w => w(l)); });
    // An engine that cannot run (quarantined, wrong CPU, corrupt download) reports 'error'
    // here. Without these two handlers the write below throws EPIPE into the main process
    // and the whole app dies with no window and no message.
    this.proc.on('error', e => { this.dead = true; this.failure = e; this.waiters.slice().forEach(w => w(null)); });
    this.proc.stdin.on('error', () => { this.dead = true; });
    this.proc.on('exit', () => { this.dead = true; this.waiters.slice().forEach(w => w(null)); });
    this.threads = threads; this.hash = hash;
  }
  send(s) { if (this.dead) return; try { this.proc.stdin.write(s + '\n'); } catch (e) { this.dead = true; } }
  // An optional timeout belongs here rather than around the promise: a waiter that timed out
  // stayed in the list, so every line the engine printed afterwards called a listener that had
  // already been abandoned. One per timeout, for the life of the engine.
  until(test, ms, msg) {
    return new Promise((res, rej) => {
      let timer = null;
      const drop = () => { this.waiters = this.waiters.filter(x => x !== w); if (timer) clearTimeout(timer); };
      const w = (l, ab) => {
        if (ab || l === null) { drop(); return rej(ab ? ABORTED() : new Error('engine exited')); }
        if (test(l)) { drop(); res(); }
      };
      this.waiters.push(w);
      if (ms) timer = setTimeout(() => { drop(); rej(Object.assign(new Error(msg || 'engine timeout'), { code: 'timeout' })); }, ms);
    });
  }
  async init() {
    const a = this.until(l => l.startsWith('uciok'), INIT_TIMEOUT_MS, 'engine did not answer uci');
    this.send('uci'); await a;
    for (const o of [`Threads value ${this.threads}`, `Hash value ${this.hash}`, 'MultiPV value 2']) this.send('setoption name ' + o);
    const b = this.until(l => l.startsWith('readyok'), INIT_TIMEOUT_MS, 'engine did not answer isready');
    this.send('isready'); await b;
  }
  // depth is the quality ceiling; movetime is the hard per-position time cap, so one long
  // position can never stall a whole game analysis.
  analyze(fen, depth, movetime, searchmoves) {
    const myGen = this.gen;
    const run = () => new Promise((res, rej) => {
      if (this.dead) return rej(new Error('engine exited'));
      if (myGen !== this.gen) return rej(ABORTED());   // cancelled while queued
      const best = {}; let fin = false;
      const done = (fn, v) => { if (fin) return; fin = true; this.waiters = this.waiters.filter(x => x !== w); fn(v); };
      const w = (l, ab) => {
        if (fin) return;
        if (ab) return done(rej, ABORTED());
        if (l === null) return done(rej, new Error('engine exited'));
        if (l.startsWith('info') && l.includes(' pv ') && !l.includes('bound')) {
          const k = +((/multipv (\d+)/.exec(l) || [0, 1])[1]), sc = /score (cp|mate) (-?\d+)/.exec(l); if (!sc) return;
          let v = +sc[2]; if (sc[1] === 'mate') v = v > 0 ? 10000 - v : -10000 - v;
          best[k] = [v, l.split(' pv ')[1].trim().split(' ')];
        } else if (l.startsWith('bestmove')) {
          const sg = fen.split(' ')[1] === 'w' ? 1 : -1, ks = Object.keys(best).sort((a, b) => a - b);
          done(res, ks.length ? ks.map(k => ({ cp: best[k][0] * sg, pv: best[k][1] })) : [{ cp: 0, pv: [] }]);
        }
      };
      this.waiters.push(w);
      this.send('position fen ' + fen);
      this.send('go depth ' + depth + (movetime ? ' movetime ' + movetime : '') + (searchmoves ? ' searchmoves ' + searchmoves : ''));
    });
    this.pending++;
    const out = this.queue.then(run, run);
    this.queue = out.catch(() => {});
    return out.finally(() => { this.pending--; });
  }
  // Stop = reject everything in flight and everything still queued, tell Stockfish to halt the
  // running search, then wait for readyok before releasing the queue. Stockfish answers the
  // stopped search with "bestmove" first, so this barrier is what keeps that stale bestmove from
  // ever being read as the answer to the next search.
  async stop() {
    if (this.dead) return;
    this.gen++;
    this.waiters.slice().forEach(w => w(null, true));
    this.send('stop');
    const r = this.until(l => l.startsWith('readyok'));
    this.send('isready');
    this.queue = this.queue.then(() => r, () => r).catch(() => {});
    try { await r; } catch (e) {}
  }
  close() { try { this.send('quit'); this.proc.kill(); } catch (e) {} }
}
// A full game is dozens of positions searched one after another. One engine process per core-pair,
// each with its own thread count, turns that serial walk into real parallel work; a single engine
// with all the threads is slower in total because Lazy SMP gains flatten out while positions queue.
// Engine memory is sized to the machine instead of a fixed number: a small laptop must never
// hand Stockfish more RAM than the app itself uses. Roughly 6% of system RAM in total, never
// below 64MB or above 768MB, split across the processes below.
const HASH_SHARE = 1 / 16, HASH_MIN = 64, HASH_MAX = 768, HASH_FLOOR = 32, HASH_PER_CORE = 96;
function enginePlan() {
  const cores = os.cpus().length || 2;
  const ramMb = Math.round(os.totalmem() / (1024 * 1024));
  const procs = cores >= 8 && ramMb >= 8192 ? 4 : cores >= 4 && ramMb >= 4096 ? 2 : 1;
  // a machine with few cores has nothing to cache for, so core count caps the share too
  const totalHash = Math.min(HASH_MAX, Math.max(HASH_MIN, Math.round(ramMb * HASH_SHARE)), Math.max(HASH_MIN, cores * HASH_PER_CORE));
  return { cores, procs, hash: Math.max(HASH_FLOOR, Math.round(totalHash / procs)), threads: Math.max(1, Math.floor((cores - 1) / procs)) };
}
// An engine nobody is using is just reserved memory, so the pool shuts down after a few idle
// minutes and starts again on the next analysis (about 100ms).
const IDLE_MS = Number(process.env.CL_ENGINE_IDLE_MS) || 5 * 60 * 1000;

class EnginePool {
  constructor(exe) {
    this.exe = exe;
    const plan = enginePlan();
    this.cores = plan.cores;
    this.size = plan.procs;
    this.threads = plan.threads;
    this.hash = plan.hash;
    this.engines = [];
    this.name = 'Stockfish';
    this.timer = null;
  }
  async start() {
    const engines = Array.from({ length: this.size }, () => new Engine(this.exe, this.threads, this.hash));
    this.engines = engines;
    this.closed = false;
    try { await Promise.all(engines.map(e => e.init())); }
    catch (e) { engines.forEach(e => e.close()); if (this.engines === engines) this.engines = []; throw e; }   // never leave a half-started pool behind
    // close() ran while these were booting (idle timer, app shutdown): do not leave them running.
    if (this.closed) { engines.forEach(e => e.close()); if (this.engines === engines) this.engines = []; throw new Error('pool closed'); }
    this.name = engines[0].name;
    this.touch();
  }
  // One start at a time. After an idle shutdown the first analysis fires several requests at
  // once, and each of them used to see an empty pool and call start(): every start overwrote
  // this.engines, and the processes it replaced were never closed - they kept their cores and
  // their hash for the life of the app, once per idle cycle.
  async ensure() {
    if (!this.engines.length) {
      if (!this.starting) this.starting = this.start().finally(() => { this.starting = null; });
      await this.starting;
    }
    this.touch();
  }
  touch() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), IDLE_MS);
    if (this.timer.unref) this.timer.unref();
  }
  async analyze(fen, depth, movetime, searchmoves) {
    await this.ensure();
    let pick = this.engines[0];
    for (const e of this.engines) if (e.pending < pick.pending) pick = e;
    return pick.analyze(fen, depth, movetime, searchmoves);
  }
  async stop() { await Promise.all(this.engines.map(e => e.stop())); }
  close() {
    clearTimeout(this.timer);
    this.timer = null;
    this.closed = true;
    this.engines.forEach(e => e.close());
    this.engines = [];
  }
}
// Legality has one source of truth and it is in the page: chess.js, bundled in app/index.html,
// validates every move, generates the legal move list and produces the FENs the engine is asked
// about. This expression is not a second rules engine - it only refuses a string that could not
// be a position at all, so a malformed request never reaches the engine. If the two ever disagree
// about a position, the page wins; keep it that way rather than growing rules here.
const FEN_RE = /^[1-8pnbrqkPNBRQK\/]{15,90} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d{1,3} \d{1,4}$/;

/* ---------------- encrypted storage ---------------- */
function makeStore(dir, protect) {
  fs.mkdirSync(dir, { recursive: true });
  const keyFile = path.join(dir, 'key.bin'), dataFile = path.join(dir, 'library.enc'), settingsFile = path.join(dir, 'settings.enc');
  let key = null, data = { games: [], settings: {} };
  // A missing key file means "first run" and we mint one. Any other read error (EACCES, EBUSY,
  // a locked handle) means the key is there and we simply cannot see it: minting a new key over
  // it would make the existing library permanently unreadable, so we refuse instead.
  let storeErr = null, degraded = false;
  const getKey = () => {
    if (key) return key;
    let raw;
    try { raw = fs.readFileSync(keyFile); }
    catch (e) {
      if (e.code !== 'ENOENT') throw Object.assign(new Error('the key file could not be read (' + e.code + ')'), { code: 'key_unreadable' });
      key = crypto.randomBytes(32); fs.writeFileSync(keyFile, protect ? protect.enc(key) : key, { mode: 0o600 }); return key;
    }
    const k = protect ? protect.dec(raw) : raw;
    if (!k || k.length !== 32) throw Object.assign(new Error('the key file is not a valid key'), { code: 'key_unreadable' });
    key = k; return key;
  };
  const encrypt = obj => {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', getKey(), iv); c.setAAD(Buffer.from('chesslens-v1'));
    const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') });
  };
  const decrypt = txt => {
    const j = JSON.parse(txt), d = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(j.iv, 'base64')); d.setAAD(Buffer.from('chesslens-v1')); d.setAuthTag(Buffer.from(j.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(j.ct, 'base64')), d.final()]).toString('utf8'));
  };
  const writeEnc = (file, obj) => {
    if (degraded) throw Object.assign(new Error(storeErr || 'the library is not writable'), { code: 'store_readonly' });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, encrypt(obj), { mode: 0o600 });
    try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch (e) {}
    // Windows can hold the library open for a moment (indexer, antivirus, another handle), and
    // rename over a locked file fails with EPERM/EBUSY. Retry briefly, then fall back to a copy.
    for (let i = 0; i < 6; i++) {
      try { fs.renameSync(tmp, file); return; }
      catch (e) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
        if (i === 5) { fs.copyFileSync(tmp, file); try { fs.unlinkSync(tmp); } catch (_) {} return; }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
  };
  // Games and settings are two files. They used to be one, and every save - including every
  // settings toggle, a theme switch or a volume slider - re-encrypted and rewrote the whole
  // library, megabytes of PGNs and evaluations, plus a copy of the previous file as .bak. Two
  // files mean a settings change writes a few hundred bytes and leaves the games untouched.
  const flush = () => writeEnc(dataFile, { games: data.games });
  const flushSettings = () => writeEnc(settingsFile, { settings: data.settings });
  try { if (fs.existsSync(dataFile)) data = decrypt(fs.readFileSync(dataFile, 'utf8')); }
  catch (e) {
    const unreadableKey = e && e.code === 'key_unreadable';
    let recovered = false;
    if (!unreadableKey) {
      try { data = decrypt(fs.readFileSync(dataFile + '.bak', 'utf8')); recovered = true; storeErr = 'the library was restored from its backup'; }
      catch (_) {}
    }
    if (!recovered) {
      if (unreadableKey) { degraded = true; storeErr = 'the key file could not be read, so the library was left untouched and changes will not be saved'; }
      else { try { fs.renameSync(dataFile, dataFile + '.corrupt-' + Date.now()); } catch (_) {} data = { games: [], settings: {} }; storeErr = 'the library could not be decrypted and was moved aside'; }
    }
  }
  // Settings live in their own file now. A library written by an older version still carries
  // them inside library.enc, so they are read from there when the separate file is not there
  // yet; the first settings change writes the new file.
  try {
    if (fs.existsSync(settingsFile)) { const s2 = decrypt(fs.readFileSync(settingsFile, 'utf8')); if (s2 && typeof s2.settings === 'object' && s2.settings) data.settings = s2.settings; }
  } catch (e) { storeErr = storeErr || 'the settings could not be read, so the saved preferences were left at their defaults'; }
  const PROTO_RE = /"(__proto__|constructor|prototype)"\s*:/;
  const okGame = g => g && typeof g.id === 'string' && /^[a-z0-9]{1,16}$/.test(g.id) && typeof g.pgn === 'string' && g.pgn.length < 300000 && Array.isArray(g.ev) && g.ev.length < 1000;
  return {
    // The library arrives as an index, not as the whole library: a game carries its PGN and
    // every position's evaluation, which is most of the file. The page fetches one game's body
    // when it opens it, so startup cost stays flat as the library grows.
    // The index is read once at startup and kept in memory, so it carries only what the library
    // list draws. Avatars are two base64 images per game (up to 90KB each): leaving them in here
    // made startup slower and heavier with every imported game, for pictures the list does not
    // show. The open game is fetched whole, avatars included.
    index: () => ({ settings: data.settings, games: data.games.map(({ pgn, ev, pm, meta, ...rest }) => {
      if (!meta) return rest;
      const { av, ...head } = meta;
      return { ...rest, meta: head };
    }) }),
    game: id => data.games.find(g => g.id === id) || null,
    // No cap: a library that quietly drops the oldest game to make room for a new one loses
    // data the user never agreed to lose, and the count they see is the only hint. Growth is
    // the user's call, and they can delete what they do not want.
    putGame(g) { if (!okGame(g)) throw Object.assign(new Error('bad game'), { code: 'bad_game' }); data.games = [g, ...data.games.filter(x => x.id !== g.id)]; flush(); },
    // A restore used to send one game at a time, and every one of those writes re-encrypted the
    // games already restored: 200 games cost 200 rewrites of a growing file, which is the O(N^2)
    // the restore was paying. The whole set goes in with one write. A bad entry rejects the
    // request instead of being dropped silently.
    putGames(list) {
      if (!Array.isArray(list) || list.length > 20000) throw Object.assign(new Error('bad games'), { code: 'bad_game' });
      if (!list.every(okGame)) throw Object.assign(new Error('bad game'), { code: 'bad_game' });
      const seen = new Set();
      list = list.filter(g => { if (seen.has(g.id)) return false; seen.add(g.id); return true; });
      const ids = seen;
      data.games = [...list, ...data.games.filter(x => !ids.has(x.id))];
      flush();
      return list.length;
    },
    delGame(id) { data.games = data.games.filter(x => x.id !== id); flush(); },
    setSettings(s) {
      // Every rejection here carries code 'bad_settings' so the HTTP layer answers 400: a bare
      // Error fell through to the catch-all and came back as a 500, which reads like the app
      // broke rather than like the caller sent the wrong shape.
      if (!s || typeof s !== 'object' || Array.isArray(s) || JSON.stringify(s).length > 300000) throw Object.assign(new Error('bad settings'), { code: 'bad_settings' });
      // No prototype keys: settings get spread into objects all over the page, and a
      // "__proto__" key would land on Object.prototype instead of on the settings object.
      if (PROTO_RE.test(JSON.stringify(s))) throw Object.assign(new Error('bad settings'), { code: 'bad_settings' });
      data.settings = s; flushSettings();
    },
    wipe() { data.games = []; flush(); },
    // A backup has to carry the whole game, not the index the page loads at startup: the index
    // drops pgn, ev and pm, so a backup built from it restores games with no moves and no analysis.
    exportAll() { return { v: 1, at: new Date().toISOString(), settings: data.settings, games: data.games }; },
    error: () => storeErr,
    writable: () => !degraded,
    file: dataFile
  };
}

/* ---------------- network (allow-listed hosts only) + imports ---------------- */
const IMP = require('./implib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hostOf = u => new URL(u).host;
function makeNet(fetchImpl) {
  const avOk = u => IMP.AV_RE.test(u) || (process.env.CL_TEST === '1' && u.startsWith(UP.chesscom));
  const allowed = new Set([hostOf(UP.chesscom), hostOf(UP.lichess)]);
  async function raw(url, accept) {
    if (!allowed.has(hostOf(url))) throw Object.assign(new Error('blocked host'), { code: 'blocked_host' });
    let last;
    // A 429 means "slow down", not "try again immediately": the old ladder (0.5s, 1s, 1.5s)
    // hammered the host that had just asked for a pause, which is how an import turned into a
    // rate-limit failure. Honour Retry-After when it is offered, and back off further each time.
    const BACKOFF = [800, 2500, 6000];
    for (let a = 0; a < 3; a++) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000);
      try {
        const r = await fetchImpl(url, { signal: ac.signal, headers: { 'User-Agent': UA, Accept: accept || 'application/json' }, redirect: 'follow' });
        if (r.ok) return r;
        const e = new Error('upstream ' + r.status); e.status = r.status;
        if (r.status === 404) { e.code = 'not_found'; throw e; }
        if (r.status === 403) e.code = 'blocked'; else if (r.status === 429) e.code = 'rate_limited'; else e.code = 'upstream';
        last = e; if (r.status < 500 && r.status !== 429) throw e;
        if (r.status === 429) { const ra = Number(r.headers.get('retry-after')); if (ra > 0) e.retryAfter = Math.min(30, ra) * 1000; }
      } catch (e) {
        if (e.code === 'not_found' || e.code === 'blocked') throw e;
        if (!e.code) e.code = e.name === 'AbortError' ? 'timeout' : /ENOTFOUND|ECONNREFUSED|fetch failed|ERR_|network/i.test(String(e.message)) ? 'network' : 'upstream';
        last = e;
      } finally { clearTimeout(to); }
      await sleep(last && last.retryAfter ? last.retryAfter : BACKOFF[a]);
    }
    throw last;
  }
  const getText = async (url, accept) => { const t = await (await raw(url, accept)).text(); if (t.length > 12e6) throw new Error('too large'); return t; };
  const getJSON = async url => JSON.parse(await getText(url));
  async function dataUri(url) {
    try {
      if (!avOk(url)) return '';
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
      try {
        const r = await fetchImpl(url, { signal: ac.signal, headers: { 'User-Agent': UA, Accept: 'image/*' }, redirect: 'follow' });
        const ct = (r.headers.get('content-type') || '').split(';')[0];
        if (!r.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(ct)) return '';
        const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 90000) return '';
        return `data:${ct};base64,${buf.toString('base64')}`;
      } finally { clearTimeout(to); }
    } catch (e) { return ''; }
  }
  return IMP.mk({ UP, getText, getJSON, dataUri, avOk: avOk });
}
const USER_RE = IMP.USER_RE;
const HTTP_FOR = { not_found: 404, blocked: 502, rate_limited: 429, timeout: 504, network: 502, upstream: 502 };

/* ---------------- bundled static assets (logo, favicon, sound files shipped with the app) ---------------- */
const ASSET_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4' };
function serveAsset(root, pathname, res, secHeaders) {
  if (pathname === '/sounds/index.json') {   // lets the page load only the sound files that really exist (no 404 noise)
    secHeaders(res); let list = [];
    try { list = fs.readdirSync(path.join(root, 'sounds')).filter(f => /^(move|capture|castle|check|promote|checkmate|draw|stalemate|correct|wrong)\.(mp3|wav|ogg|m4a)$/.test(f)); } catch (e) { /* none */ }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(list)); return true;
  }
  const m = /^\/(assets|sounds)\/([\w.-]+)$/.exec(pathname); if (!m) return false;
  const ext = m[2].split('.').pop().toLowerCase(), type = ASSET_EXT[ext], file = path.join(root, m[1], m[2]);
  secHeaders(res);
  if (!type || !file.startsWith(path.join(root, m[1]) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return true; }
  const h = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
  if (ext === 'svg') h['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
  res.writeHead(200, h); res.end(fs.readFileSync(file)); return true;
}

/* ---------------- http server ---------------- */
function secHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'); res.setHeader('Cache-Control', 'no-store');
}
function buildIndex(file, token) {
  // The HTML parser normalises CRLF and CR to LF before it tokenises, so the script text the
  // browser hashes for CSP is never the raw file text on a CRLF checkout (git on Windows,
  // core.autocrlf=true). Hash and serve the same normalised string or every inline-script
  // hash stops matching and the whole UI silently stays dead.
  const html = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').split('%%TOKEN%%').join(token);
  const hashes = []; html.replace(/<script(?![^>]*\b(?:type|src)\s*=)[^>]*>([\s\S]*?)<\/script>/g, (_, body) => { hashes.push(`'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`); return ''; });
  const csp = ["default-src 'none'", `script-src 'self' ${hashes.join(' ')} blob: 'wasm-unsafe-eval'`, 'worker-src blob:', "style-src 'unsafe-inline'", "img-src 'self' data: https://images.chesscomfiles.com https://*.chesscomfiles.com",
    'font-src data:', "media-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "object-src 'none'"].join('; ');
  return { html, csp };
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function start({ root, engine, port = 0, dataDir, protect, fetch: fetchImpl }) {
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
  const index = buildIndex(path.join(root, 'index.html'), token);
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
      if (u.pathname === '/implib.js') {   // one copy of the import logic, shared by server and page
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(__dirname, 'implib.js')));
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
      if (P === '/api/store' && M === 'GET') return json(res, 200, store.index());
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
      if (P === '/api/settings' && M === 'PUT') { store.setSettings(JSON.parse(await readBody(req, 320000))); return json(res, 200, { ok: 1 }); }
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
