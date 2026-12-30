/* The pool: how many Stockfish processes to run, how much memory to give them, and when to
 * shut them down. The protocol itself is in uci.js. */
'use strict';
const os = require('os');
const { Engine, ABORTED } = require('./uci.js');

// A full game is dozens of positions searched one after another. One engine process per core-pair,
// each with its own thread count, turns that serial walk into real parallel work; a single engine
// with all the threads is slower in total because Lazy SMP gains flatten out while positions queue.
// Engine memory is sized to the machine instead of a fixed number: a small laptop must never
// hand Stockfish more RAM than the app itself uses. Roughly a tenth of system RAM in total, never
// below 128MB or above 1GB - and that is the total for the whole pool, in every profile, not a
// figure per process. The same budget is what "max" spends; it spends it on more processes and
// more threads, not on a bigger pile of hash tables.
const HASH_SHARE = 1 / 10, HASH_MIN = 128, HASH_MAX = 1024, HASH_FLOOR = 64, HASH_PER_CORE = 128;
// The Light switch: one process, one thread, and a hash a 2GB machine will not miss. It is the
// smallest footprint the app can analyse in, and it is the slowest analysis it can do.
const LIGHT_HASH = 128;
// F08: three profiles instead of one automatic plan. Eco is for a throttled laptop or a VM: one
// process, one thread, a hash small enough not to matter. Max is the whole machine. Balanced is
// what the app has always chosen by itself, and stays the default so nothing changes for anyone
// who has not asked for something else.
const ECO_HASH = 64;
const PROFILES = ['eco', 'balanced', 'max'];
const ECO_DEPTH = 18, MAX_DEPTH = 30;   // the quality ceiling per profile
/* eslint-disable-next-line complexity -- four profiles, a core count, a memory budget and a floor:
   the arithmetic is the plan, and splitting it would scatter the numbers it is made of. */
function enginePlan(light, profile) {
  const cores = os.cpus().length || 2;
  const ramMb = Math.round(os.totalmem() / (1024 * 1024));
  // The Light switch is the eco profile under its older name; a stored profile wins over it, and an
  // unknown value falls back to the automatic plan rather than failing a boot.
  const p = PROFILES.includes(profile) ? profile : (light ? 'eco' : 'balanced');
  if (p === 'eco') return { cores, procs: 1, hash: light ? LIGHT_HASH : ECO_HASH, threads: 1, light: true, profile: 'eco' };
  // Max means the whole machine working on one position at a time: every process it can run, and
  // every thread those processes can hold. The memory is the same tenth of RAM the automatic plan
  // spends, divided across them - the old line handed the whole budget to each process and asked
  // for cores-1 threads in each, which on 8 cores/16GB was 4GB of hash tables and 28 threads.
  if (p === 'max') {
    const procs = Math.max(1, Math.min(4, cores - 1));
    const total = Math.min(HASH_MAX, Math.max(HASH_MIN, Math.round(ramMb * HASH_SHARE)));
    // The cores are spread over the processes rather than given to each of them: 8 cores and 4
    // processes is 2 threads each, not 7 each. Rounded, so a machine that does not divide evenly
    // still uses its cores instead of leaving the remainder idle.
    return { cores, procs, hash: Math.max(HASH_FLOOR, Math.round(total / procs)), threads: Math.max(1, Math.round(cores / procs)), light: false, profile: 'max' };
  }
  const procs = cores >= 8 && ramMb >= 8192 ? 4 : cores >= 4 && ramMb >= 4096 ? 2 : 1;
  // a machine with few cores has nothing to cache for, so core count caps the share too
  const totalHash = Math.min(HASH_MAX, Math.max(HASH_MIN, Math.round(ramMb * HASH_SHARE)), Math.max(HASH_MIN, cores * HASH_PER_CORE));
  // One thread per process left half of a four-core machine and half of an eight-core one idle:
  // two processes on four cores asked for floor(3/2)=1 thread each. From four cores up the whole
  // machine is used; below that one core is left to the app, where there is nothing to spare.
  const usable = cores >= 4 ? cores : Math.max(1, cores - 1);
  return { cores, procs, hash: Math.max(HASH_FLOOR, Math.round(totalHash / procs)), threads: Math.max(1, Math.floor(usable / procs)), light: false, profile: 'balanced' };
}
// An engine nobody is using is just reserved memory, so the pool shuts down after a few idle
// minutes and starts again on the next analysis (about 100ms).
const IDLE_MS = Number(process.env.CL_ENGINE_IDLE_MS) || 5 * 60 * 1000;

class EnginePool {
  constructor(exe, opts) {
    this.exe = exe;
    this.light = !!(opts && opts.light);
    this.profile = (opts && opts.profile) || null;
    // Set here as well as in applyPlan(), and not only there: the type checker cannot see an
    // assignment made inside a method, and a field it cannot see assigned is `number | undefined`
    // to every caller - which is what a Light switch turned the pool's own size into.
    const plan = enginePlan(this.light, this.profile);
    this.cores = plan.cores;
    this.size = plan.procs;
    this.threads = plan.threads;
    this.hash = plan.hash;
    this.engines = [];
    this.name = 'Stockfish';
    this.timer = null;
  }
  // The plan the pool is built from: how many processes, how many threads each, how much hash.
  applyPlan() {
    const plan = enginePlan(this.light, this.profile);
    this.cores = plan.cores;
    this.size = plan.procs;
    this.threads = plan.threads;
    this.hash = plan.hash;
  }
  // The Light switch, from the settings. The processes holding the old thread and hash counts are
  // closed now and the next analysis starts the new plan; close() marks the pool closed so a start
  // racing it cannot leave processes behind, so the flag is cleared for the rebuild.
  // F08: eco caps the quality ceiling as well as the footprint. Depth is the other half of the
  // cost - a depth-30 search on one thread takes minutes - so the profile that exists to keep a
  // weak machine usable has to bound it.
  depthCap() {
    return enginePlan(this.light, this.profile).profile === 'eco' ? ECO_DEPTH : MAX_DEPTH;
  }
  setLight(light) {
    light = !!light;
    if (light === this.light) return false;
    this.light = light;
    this.applyPlan();
    this.close();
    this.closed = false;
    return true;
  }
  async start() {
    const engines = Array.from({ length: this.size }, () => new Engine(this.exe, this.threads, this.hash));
    // Every line the engine prints is activity: a long search must not be closed by the idle timer
    // that was set when it started.
    for (const e of engines) e.onActivity = () => this.touch();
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
  // What the engine said on stderr, for the error the page shows. Empty when it said nothing.
  diagnostics() {
    const e = this.engines && this.engines[0];
    return e ? { stderr: e.stderr || '', exitCode: e.exitCode == null ? null : e.exitCode, name: e.name } : { stderr: '', exitCode: null, name: null };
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

module.exports = { EnginePool, enginePlan, IDLE_MS, LIGHT_HASH, ECO_HASH, PROFILES, Engine, ABORTED };
