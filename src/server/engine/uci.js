'use strict';
/* Stockfish's protocol: one process, its lines, its queue and its generation counter.
 * The pool that decides how many of these to run lives in pool.js. */
const { spawn } = require('child_process'), readline = require('readline'), os = require('os');

const ABORTED = () => Object.assign(new Error('aborted'), { code: 'aborted' });
// Stockfish 19 is a 100MB binary: a cold start (first launch, cold page cache, an antivirus
// reading the file) can take 7s or more before it answers uci. A 5s budget here is what made
// some launches report "engine did not answer uci" and analyse at depth 12 instead of 20. The
// budget is generous now, and nothing waits on it except the engine itself.
const INIT_TIMEOUT_MS = Number(process.env.CL_INIT_TIMEOUT_MS) || 30000;
// The `go` line, in one place. UCI takes searchmoves as a space-separated list, and this used to
// be string-concatenated with an array: two moves went out as "a2a3,b2b3", which the engine ignores
// as a single unknown move, so every call with more than one move was silently wrong. The page only
// ever sends one today, which is the only reason it never showed.
const STDERR_KEEP = 4096;   // the last few KB of the engine's own complaints

function goLine(depth, movetime, searchmoves) {
  const sm = Array.isArray(searchmoves)
    ? searchmoves.filter(m => typeof m === 'string' && m).join(' ')
    : String(searchmoves || '').trim();
  return 'go depth ' + depth + (movetime ? ' movetime ' + movetime : '') + (sm ? ' searchmoves ' + sm : '');
}

const WATCHDOG_MS = Number(process.env.CL_SEARCH_WATCHDOG_MS) || 60 * 1000;   // F08: the hard stop for a search with no movetime
// A timed search stops itself: the engine answers at movetime. "The engine answers" is a promise,
// not a guarantee - a process that is stopped, wedged or killed mid-search sends no bestmove - so
// the timed search gets a watchdog too, and this is how long past its own deadline the reply is
// still worth waiting for.
const SEARCH_GRACE_MS = Number(process.env.CL_SEARCH_GRACE_MS) || 15000;

class Engine {
  /** @type {null|(() => void)} */
  onActivity = null;   // set by the pool: a line from the engine keeps the idle timer alive
  // F16: `spawnFn` is the seam a test uses to drive the protocol without a binary. It defaults to
  // the real spawn, so nothing about the running app changes.
  constructor(exe, threads, hash, spawnFn = spawn) {
    // stderr was discarded, so a binary that could not run - quarantined by the OS, an illegal
    // instruction on an old CPU, a missing shared library - said only "engine exited". The last
    // few KB are kept and travel with the failure, so the app can say what happened.
    this.stderr = '';
    this.proc = spawnFn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    // F08: on a small machine the analysis was competing with the window on equal terms. Below
    // normal is the setting that keeps the app usable while Stockfish works; it is best effort,
    // because a locked-down system can refuse it and that is not a reason to fail a search.
    try { if (this.proc.pid) os.setPriority(this.proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); }
    catch (e) { /* the engine runs at normal priority; the search still works */ }
    if (this.proc.stderr) this.proc.stderr.on('data', d => { this.stderr = (this.stderr + d.toString()).slice(-STDERR_KEEP); });
    this.waiters = []; this.name = 'Stockfish'; this.queue = Promise.resolve(); this.pending = 0; this.gen = 0;
    this.rl = readline.createInterface({ input: this.proc.stdout });
    this.rl.on('line', l => {
      if (l.startsWith('id name')) this.name = l.slice(8).trim();
      // A search that is running is activity, and the idle timer has to know it: it was touched
      // only when a search started, so a long one could be closed underneath itself.
      if (this.onActivity) this.onActivity();
      this.waiters.slice().forEach(w => w(l));
    });
    // An engine that cannot run (quarantined, wrong CPU, corrupt download) reports 'error'
    // here. Without these two handlers the write below throws EPIPE into the main process
    // and the whole app dies with no window and no message.
    this.proc.on('error', e => { this.dead = true; this.failure = e; this.waiters.slice().forEach(w => w(null)); });
    this.proc.on('exit', code => { if (!this.dead) this.exitCode = code; });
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
      const best = {}; let fin = false, maxd = 0;
      /** @type {any} */ let watchdog = null;
      const done = (fn, v) => {
        if (fin) return;
        fin = true;
        if (watchdog) clearTimeout(watchdog);
        this.waiters = this.waiters.filter(x => x !== w);
        fn(v);
      };
      const w = (l, ab) => {
        if (fin) return;
        if (ab) return done(rej, ABORTED());
        if (l === null) return done(rej, new Error('engine exited'));
        if (l.startsWith('info') && l.includes(' pv ') && !l.includes('bound')) {
          // The depth the search actually reached, not the one it was asked for: "go depth 30"
          // is a ceiling, and a position that runs out of time stops short of it. It travels
          // with the line so a caller can say what the engine did instead of what it was told.
          const dm = /depth (\d+)/.exec(l); if (dm) maxd = Math.max(maxd, +dm[1]);
          const k = +((/multipv (\d+)/.exec(l) || [0, 1])[1]), sc = /score (cp|mate) (-?\d+)/.exec(l); if (!sc) return;
          let v = +sc[2]; if (sc[1] === 'mate') v = v > 0 ? 10000 - v : -10000 - v;
          best[k] = [v, l.split(' pv ')[1].trim().split(' ')];
        } else if (l.startsWith('bestmove')) {
          const sg = fen.split(' ')[1] === 'w' ? 1 : -1, ks = Object.keys(best).sort((a, b) => a - b);
          done(res, ks.length ? ks.map(k => ({ cp: best[k][0] * sg, pv: best[k][1], depth: maxd })) : [{ cp: 0, pv: [], depth: maxd }]);
        }
      };
      this.waiters.push(w);
      this.send('position fen ' + fen);
      this.send(goLine(depth, movetime, searchmoves));
      // F08: a search with no movetime has no end but its own depth, so a slow position could run
      // until the app was closed - and the idle timer, which sees the engine's output as activity,
      // would never close it either. This is the hard stop the page's own cap cannot provide.
      // A timed search was left to the engine on the grounds that it has its own deadline. It has,
      // and a search that never answers one still holds the queue for ever, so it gets a watchdog
      // as well: its own budget, plus the grace the reply is given on top of it.
      watchdog = setTimeout(() => {
        done(rej, Object.assign(new Error('the engine did not finish the search in time'), { code: 'timeout' }));
        try { this.send('stop'); } catch (e) { /* already gone */ }
      }, movetime ? movetime + SEARCH_GRACE_MS : WATCHDOG_MS);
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
    // The barrier needs its own deadline. Every other wait in this file has one; this one did not,
    // so an engine that is alive but silent left the queue - and the Cancel button that awaits it -
    // waiting for a readyok that was never coming. A timeout here means the process is no use any
    // more, so it is killed and the pool replaces it.
    const r = this.until(l => l.startsWith('readyok'), INIT_TIMEOUT_MS, 'engine did not answer after stop');
    this.send('isready');
    this.queue = this.queue.then(() => r, () => r).catch(() => {});
    try {
      await r;
    } catch (e) {
      this.dead = true;
      try {
        this.proc.kill();
      } catch (_) {
        /* already gone */
      }
    }
  }
  close() { try { this.send('quit'); this.proc.kill(); } catch (e) {} }
}

module.exports = { goLine, Engine, ABORTED, INIT_TIMEOUT_MS };
