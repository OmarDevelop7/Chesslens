'use strict';
/* Stockfish's protocol: one process, its lines, its queue and its generation counter.
 * The pool that decides how many of these to run lives in pool.js. */
const { spawn } = require('child_process'), readline = require('readline');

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
      const best = {}; let fin = false, maxd = 0;
      const done = (fn, v) => { if (fin) return; fin = true; this.waiters = this.waiters.filter(x => x !== w); fn(v); };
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

module.exports = { Engine, ABORTED, INIT_TIMEOUT_MS };
