'use strict';
// The acceptance run for F07, in the shape the app actually ships: the packaged binary, the server
// in its own utility process, a 5,000-game restore through the real HTTP surface, and the memory of
// each process read from the outside while it happens.
//   node scripts/bench-packaged.js [path-to-binary]
/* global WebSocket -- the CDP client the smoke test also uses; a global in Node 22, not a module */
const { spawn, execFileSync } = require('child_process');
const http = require('http'),
  path = require('path'),
  fs = require('fs'),
  os = require('os'),
  net = require('net');

const WIN = process.platform === 'win32';
const BIN = process.argv[2] || path.join(__dirname, '..', 'dist', WIN ? 'win-unpacked' : 'linux-unpacked', WIN ? 'ChessLens.exe' : 'chesslens');
const GAMES = Number(process.env.CL_BENCH_GAMES || 5000);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-accept-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = u =>
  new Promise((res, rej) =>
    http
      .get(u, r => {
        let d = '';
        r.on('data', c => (d += c));
        r.on('end', () => res(d));
      })
      .on('error', rej)
  );
const freePort = () =>
  new Promise(res => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const a = /** @type {import('net').AddressInfo} */ (s.address());
      s.close(() => res(a.port));
    });
  });

// Memory per process, from the OS. RSS rather than the V8 heap: a heap figure only exists inside
// the process, and inventing one from here would be a guess dressed as a measurement.
function memory() {
  const out = { main: 0, utility: 0, renderer: 0, other: 0 };
  let rows;
  try {
    rows = execFileSync('ps', ['-eo', 'rss=,args='], { encoding: 'utf8' }).split('\n');
  } catch (e) {
    return out;
  }
  for (const line of rows) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/);
    if (!m || !m[2].includes(path.basename(BIN))) continue;
    const mb = Number(m[1]) / 1024;
    const args = m[2];
    if (/--type=utility/.test(args)) out.utility += mb;
    else if (/--type=renderer/.test(args)) out.renderer += mb;
    else if (/--type=/.test(args)) out.other += mb;
    else out.main += mb;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]);
  return out;
}

let proc;
(async () => {
  if (!fs.existsSync(BIN)) {
    console.error('no binary at ' + BIN + ' (build it: npx electron-builder --linux dir)');
    process.exit(1);
  }
  const PORT = await freePort();
  const args = ['--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + DATA];
  proc =
    process.platform === 'linux'
      ? spawn('xvfb-run', ['-a', '--server-args=-screen 0 1280x900x24', BIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn(BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', c => (log += c));
  proc.stderr.on('data', c => (log += c));

  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      target = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json/list')).find(t => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) {
      /* not up yet */
    }
  }
  if (!target) {
    console.error('the window never opened\n' + log.slice(-600));
    proc.kill('SIGKILL');
    process.exit(1);
  }

  const ws = new WebSocket(/** @type {any} */ (target).webSocketDebuggerUrl);
  await new Promise((ok, no) => {
    ws.addEventListener('open', ok);
    ws.addEventListener('error', no);
  });
  let idc = 1;
  const call = (method, params) =>
    new Promise(res => {
      const id = idc++,
        h = e => {
          const m = JSON.parse(e.data);
          if (m.id === id) {
            ws.removeEventListener('message', h);
            res(m);
          }
        };
      ws.addEventListener('message', h);
      ws.send(JSON.stringify({ id, method, params }));
    });
  await call('Runtime.enable', {});

  const idle = memory();
  const started = Date.now();
  const res = await call('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const UCI = ['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6'];
      const games = [];
      for (let i = 0; i < ${GAMES}; i++) {
        games.push({
          id: 'g' + i.toString(36), w: 'p' + (i % 97), b: 'p' + (i % 89), date: '2025-06-01', res: '1-0', open: 'Ruy Lopez',
          S: { aw: 84.2, ab: 79.1, cw: 3, cb: 4, pw: 0.42, pb: 0.51 },
          pgn: '[Event "x"]\\n\\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0',
          ev: Array.from({ length: 80 }, () => Array.from({ length: 3 }, (_, j) => ({ cp: j * 13 - 200, pv: UCI.slice(0, 5) }))),
          pm: Array.from({ length: 80 }, () => ({ d: 0.4, m: 'Nf3' })),
          meta: { w: 'p', b: 'q', av: { w: '', b: '' } }
        });
      }
      // The route caps a body at 24 MB, and 5,000 games of this shape are far past that, so the
      // restore goes in chunks - which is also what a page would have to do. The cap itself is a
      // separate question and is reported, not worked around silently.
      const CHUNK = 500;
      const t0 = performance.now();
      const codes = [];
      for (let i = 0; i < games.length; i += CHUNK) {
        const r = await fetch('/api/games', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(games.slice(i, i + CHUNK)) });
        codes.push(r.status);
        if (r.status !== 200) return { status: r.status, body: (await r.text()).slice(0, 120), ms: Math.round(performance.now() - t0), n: games.length, chunk: i };
      }
      return { status: 200, codes: codes.length, ms: Math.round(performance.now() - t0), n: games.length };
    })()`
  });
  const restoreMs = Date.now() - started;
  const busy = memory();

  // A second sample once the page has settled: the peak is what matters, and the peak is during.
  await sleep(1500);
  const settled = memory();

  const out = {
    games: GAMES,
    restoreMs,
    result: res.result && res.result.result && res.result.result.value,
    rssMB: { idle, during: busy, settled },
    node: process.version
  };
  console.log(JSON.stringify(out));
  fs.writeFileSync('/tmp/bench-packaged.json', JSON.stringify(out, null, 2));
  ws.close();
  proc.kill('SIGTERM');
  await sleep(1000);
  try {
    proc.kill('SIGKILL');
  } catch (e) {
    /* already gone */
  }
  fs.rmSync(DATA, { recursive: true, force: true });
  process.exit(0);
})().catch(e => {
  console.error('FAILED', e && e.message);
  try {
    proc.kill('SIGKILL');
  } catch (_) {
    /* already gone */
  }
  process.exit(1);
});
