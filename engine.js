'use strict';
/* Stockfish: one process, its protocol, and the pool that decides how many of them to run.
 * Everything here is process behaviour, so it is kept away from the HTTP layer that calls it. */
const { spawn } = require('child_process'), readline = require('readline'), os = require('os');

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
  // A Stockfish process can die on its own: an OOM kill on a small laptop, a crash, a binary
  // the system quarantined. Nothing replaced it, and because a dead engine has no pending work
  // the picker preferred it, so every analysis failed until the idle timer restarted the pool
  // five minutes later. The app looked broken and only a restart helped. A dead engine is
  // dropped here and the search is tried once more on a fresh one; a cancelled or slow search
  // is not retried, because neither is the engine's fault.
  dropDead() {
    if (this.engines.some(e => e.dead)) {
      for (const e of this.engines) if (e.dead) e.close();
      this.engines = this.engines.filter(e => !e.dead);
    }
  }
  async analyze(fen, depth, movetime, searchmoves) {
    let last = null;
    // One attempt per engine plus the fresh pool after them: a kill that takes the whole pool
    // (an OOM kill takes the group) is only fully discovered one exit at a time, because each
    // process reports its own exit event. Four engines is the largest pool there is.
    for (let attempt = 0; attempt < 5; attempt++) {
      await this.ensure();
      this.dropDead();
      // The whole pool died (or it was the only one): start a new one and search on that.
      if (!this.engines.length) { await this.ensure(); if (!this.engines.length) continue; }
      let pick = this.engines[0];
      for (const e of this.engines) if (e.pending < pick.pending) pick = e;
      try { return await pick.analyze(fen, depth, movetime, searchmoves); }
      catch (e) {
        if (e && (e.code === 'aborted' || e.code === 'timeout')) throw e;
        // "engine exited" is proof, so the engine is marked here instead of waiting for its
        // 'exit' event: on a slower machine that event had not landed yet, the next attempt
        // picked the same dead process again and the retry was spent on it.
        if (pick) pick.dead = true;
        last = e;
      }
    }
    throw last || new Error('engine exited');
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

module.exports = { Engine, EnginePool, enginePlan, ABORTED, IDLE_MS };
