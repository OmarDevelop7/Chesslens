'use strict';
// Numbers, not guesses. Builds a library of realistic games in a temp folder and measures what
// the user actually feels: how long the app takes to open a big library, how big the payload is,
// what one save costs, and how much memory the server holds while it does it.
//   node scripts/bench.js [--sizes 0,500,2000] [--out /tmp/bench.json]
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { makeStore, start } = require('../src/server/index.js');
const { execFileSync } = require('child_process');

const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const SIZES = String(arg('sizes', '0,500,2000')).split(',').map(Number);
const OUT = arg('out', '/tmp/bench.json');
const ENGINE = path.join(__dirname, '..', 'engine', 'stockfish');

const ms = t => Math.round(t * 10) / 10;
const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // microseconds -> ms

function pgn(i) {
  const head = [
    '[Event "Rated Blitz game"]',
    '[Site "https://lichess.org/' + i.toString(36) + '"]',
    '[Date "2025.' + String(1 + (i % 12)).padStart(2, '0') + '.' + String(1 + (i % 28)).padStart(2, '0') + '"]',
    '[White "player' + (i % 97) + '"]',
    '[Black "player' + (i % 89) + '"]',
    '[Result "1-0"]',
    '[WhiteElo "1' + (600 + (i % 400)) + '"]',
    '[BlackElo "1' + (600 + (i % 380)) + '"]',
    '[TimeControl "180+2"]',
    '[Termination "Normal"]'
  ];
  const moves = [];
  for (let p = 1; p <= 40; p++) moves.push(p + '. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
  return head.join('\n') + '\n\n' + moves.join(' ') + ' 1-0';
}
const UCI = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7'];
const game = i => ({
  id: 'g' + i.toString(36),
  w: 'player' + (i % 97),
  b: 'player' + (i % 89),
  date: '2025-06-01',
  res: '1-0',
  open: 'Ruy Lopez',
  S: { aw: 84.2 + (i % 9), ab: 79.1 + (i % 7), cw: 3, cb: 4, pw: 0.42, pb: 0.51 },
  pgn: pgn(i),
  ev: Array.from({ length: 80 }, (_, k) => Array.from({ length: 3 }, (_, j) => ({ cp: ((k * 7 + j * 13) % 400) - 200, pv: UCI.slice(0, 5) }))),
  pm: Array.from({ length: 80 }, () => ({ d: 0.4, m: 'Nf3' })),
  meta: { w: 'player' + (i % 97), b: 'player' + (i % 89), av: { w: 'data:image/png;base64,' + 'A'.repeat(4000), b: '' } }
});

// How long the event loop was unable to turn. A 10 ms timer that fires late by 3 s is a 3 s stall,
// which is exactly what the user feels as a frozen window; the histogram API is unreliable here
// because it only samples when the loop turns, which is the thing being measured.
const SAMPLE_MS = 10,
  P99 = 0.99;

function lagProbe(interval = SAMPLE_MS) {
  const samples = [];
  let expected = now() + interval;
  const probeStart = now();
  const t = setInterval(() => {
    const at = now();
    samples.push({ lag: Math.max(0, at - expected), atMs: at - probeStart });
    expected = at + interval;
  }, interval);
  return {
    stop() {
      clearInterval(t);
      const s = samples.map(x => x.lag).sort((a, b) => a - b);
      const p99 = s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * P99) - 1)] : 0;
      const worst = samples.reduce((a, b) => (b.lag > a.lag ? b : a), { lag: 0, atMs: 0 });
      return { p99, max: s.length ? s[s.length - 1] : 0, count: s.length, maxAtMs: worst.atMs };
    }
  };
}

async function main() {
  const results = [];
  for (const n of SIZES) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-bench-'));
    // F07: the number the finding is about. While a restore or a save runs, the event loop is what
    // the window, the title bar and the HTTP server are queued on; a blocked loop is a frozen app.
    // p99 is the honest figure - the average hides the stall that the user actually feels.
    // The games are built before the probe starts. Building 5,000 of them is a single synchronous
    // Array.from in the caller, and leaving it inside the measurement made the benchmark report its
    // own cost as the store's: it is the request arriving, not the save. It is measured separately.
    const b0 = now();
    const many = Array.from({ length: n }, (_, i) => game(i));
    const buildMs = now() - b0;
    const lag = lagProbe();
    await new Promise(r => setTimeout(r, 0));
    const t0 = now();
    const mk0 = now();
    const s = makeStore(dir);
    const mkMs = now() - mk0;
    await s.putGames(many);
    const fill = now() - t0;
    await new Promise(r => setTimeout(r, 0));
    const fillLag = lag.stop();
    const walk = (d, n = 0) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? walk(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size;
      return n;
    };
    const bytes = walk(dir);

    const t1 = now();
    const s2 = makeStore(dir);
    const open = now() - t1; // what a cold start pays
    const t2 = now();
    const idx = s2.index();
    const indexMs = now() - t2;
    const payload = JSON.stringify(idx).length;

    // A cold start in a fresh process is the number a user feels when they open the app: require
    // the server, read the library, build the list, report the memory it holds afterwards.
    const child =
      `const t0=process.hrtime.bigint();const {makeStore}=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'server', 'index.js'))});` +
      `const s=makeStore(${JSON.stringify(dir)});const idx=s.index();const t1=process.hrtime.bigint();` +
      `process.stdout.write(JSON.stringify({openMs:Number(t1-t0)/1e6,games:idx.games.length,payload:JSON.stringify(idx).length,rss:process.memoryUsage().rss/1048576,err:s.error()}));`;
    const cold = JSON.parse(execFileSync(process.execPath, ['-e', child], { encoding: 'utf8' }));
    const t3 = now();
    await s2.putGame(game(n + 1));
    const save = now() - t3;
    const t4 = now();
    const one = s2.game('g0');
    const readOne = now() - t4;

    const rss = process.memoryUsage().rss / 1048576;

    // the same library through the real HTTP surface
    // The same call the app makes, with the pieces the benchmark does not need left out on purpose:
    // no key protection (this container has no credential store), no version, the global fetch.
    const srv = await start({
      root: path.join(__dirname, '..', 'app'),
      engine: ENGINE,
      dataDir: dir,
      protect: undefined,
      key: undefined,
      version: '',
      fetch: undefined
    });
    let httpMs = -1,
      httpBytes = -1,
      coldStart = -1;
    try {
      const t5 = now();
      const r = await fetch(`http://127.0.0.1:${srv.port}/api/store`, { headers: { 'x-cl-token': srv.token } });
      httpMs = now() - t5;
      const body = await r.text();
      httpBytes = body.length;
      coldStart = now() - t5;
    } finally {
      srv.close();
    }
    const out = {
      games: n,
      libraryMB: Math.round(bytes / 1024) / 1024,
      openMs: ms(open),
      indexMs: ms(indexMs),
      payloadKB: Math.round(payload / 1024),
      saveMs: ms(save),
      readOneMs: ms(readOne),
      httpStoreMs: ms(httpMs),
      httpStoreKB: Math.round(httpBytes / 1024),
      rssMB: Math.round(rss),
      fillMs: ms(fill),
      coldOpenMs: ms(cold.openMs),
      coldRssMB: Math.round(cold.rss),
      coldGames: cold.games,
      coldErr: cold.err || null,
      buildMs: ms(buildMs),
      makeStoreMs: ms(mkMs),
      loopP99Ms: ms(fillLag.p99),
      loopMaxMs: ms(fillLag.max),
      loopMaxAtMs: ms(fillLag.maxAtMs),
      loopSamples: fillLag.count
    };
    results.push(out);
    console.log(JSON.stringify(out));
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), node: process.version, results }, null, 2));
  console.log('written', OUT);
}
main().catch(e => {
  console.error(e);
  process.exit(1);
});
