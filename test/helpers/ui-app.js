'use strict';
// The bugs fixed in 4.3.0 that only show up in the running app, each driven the way a person drives
// them: a real click on the element the page renders, and the reading taken from the page afterwards.
// They are here so the fixes stay fixed - a unit test of a handler would not have caught any of them,
// because every one was about the element the click landed on, or about what the animation painted.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const ELECTRON = path.join(ROOT, 'node_modules', '.bin', 'electron');
const hasDisplay = () => {
  if (process.env.DISPLAY) return true;
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
};
const skip = !fs.existsSync(ELECTRON)
  ? 'no Electron binary in the tree'
  : !hasDisplay()
    ? 'no display: install xvfb or run with DISPLAY set'
    : false;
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

// One game, seeded through the app's own API so the library screen and the board read it the way
// they read a real library. It ends on a position with a white pawn on e4, the piece the slide is
// measured on.
const GAME = {
  id: 'fx1',
  t: Date.now(),
  w: 'OmarBendary',
  b: 'SicilianFan',
  we: '1874',
  be: '1902',
  res: '1-0',
  date: '2026.12.23',
  open: 'Italian Game',
  pgn: '[Event "Rapid"]\n[Site "Chess.com"]\n[Date "2026.12.23"]\n[White "SicilianFan"]\n[Black "OmarBendary"]\n[Result "1-0"]\n[TimeControl "600+0"]\n\n1. e4 e5 2. Nf3 Nc6 *',
  d: 16,
  me: 'w',
  meta: { tc: '600+0' },
  v: 4,
  ev: [[{ cp: 24, pv: ['e2e4', 'e7e5'] }], [{ cp: 18, pv: ['g1f3'] }], [{ cp: 12, pv: ['b8c6'] }]],
  pm: [null, 'e2e4', 'g1f3'],
  S: {
    aw: 84,
    ab: 76,
    cw: { best: 2, good: 1, inacc: 0, mistake: 0, blunder: 0 },
    cb: { best: 2, good: 0, inacc: 1, mistake: 0, blunder: 0 },
    pw: [2, 1, 0],
    pb: [2, 0, 1]
  }
};

/** @returns {Promise<{ev:Function,waitFor:Function,call:Function,close:Function}>} */
async function boot() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-ui-'));
  const port = 9500 + Math.floor(Math.random() * 300);
  const args = [ELECTRON, '.', '--no-sandbox', '--remote-debugging-port=' + port, '--user-data-dir=' + profile];
  const cmd = process.env.DISPLAY ? ELECTRON : 'xvfb-run';
  const argv = process.env.DISPLAY ? args.slice(1) : ['-a', '--server-args=-screen 0 1400x1000x24', ...args];
  const child = spawn(cmd, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  child.stdout.on('data', c => (log += c));
  child.stderr.on('data', c => (log += c));
  const pid = child.pid;
  const kill = () => {
    try {
      if (pid) process.kill(-pid, 'SIGKILL');
    } catch (e) {
      try {
        child.kill('SIGKILL');
      } catch (x) {
        /* gone */
      }
    }
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch (e) {
      /* the OS reaps it */
    }
  };
  /** @type {any} */
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      const j = JSON.parse(await get('http://127.0.0.1:' + port + '/json/list'));
      target = j.find(t => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) {
      /* not up yet */
    }
  }
  if (!target) {
    kill();
    throw new Error('the app did not open a page\n' + log.slice(-800));
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  let id = 1;
  const call = (method, params) =>
    new Promise(res => {
      const mine = id++;
      const h = e => {
        const m = JSON.parse(e.data);
        if (m.id === mine) {
          ws.removeEventListener('message', h);
          res(m);
        }
      };
      ws.addEventListener('message', h);
      ws.send(JSON.stringify({ id: mine, method, params }));
    });
  await call('Runtime.enable', {});
  const ev = async expr => {
    const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      throw new Error('page: ' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result && r.result.result && r.result.result.value;
  };
  const waitFor = async (expr, what, ms = 60000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await ev(expr)) return true;
      await sleep(200);
    }
    throw new Error('timed out waiting for ' + what);
  };
  await waitFor("location.port!=='' && !!document.querySelector('#appnav')", 'the app');
  // The game goes in through the API the page itself writes to, and the page is reloaded so the
  // library it draws is the library it holds. A seed that silently failed would leave these tests
  // reading empty states, so the count is checked.
  const seeded = await ev(`(async()=>{
    await fetch('/api/game',{method:'PUT',headers:{'content-type':'application/json'},body:${JSON.stringify(JSON.stringify(GAME))}});
    const r=await (await fetch('/api/store')).json();
    return (r.games||[]).length})()`);
  if (seeded !== 1) {
    kill();
    throw new Error('the library holds ' + seeded + ' games after seeding');
  }
  await ev('location.reload()');
  await sleep(1500);
  await waitFor("location.port!=='' && !!document.querySelector('#appnav')", 'the app after the reload');
  const handle = {
    ev,
    waitFor,
    call,
    close: async () => {
      try {
        ws.close();
      } catch (e) {
        /* already gone */
      }
      kill();
    }
  };
  APPS.push(handle);
  return handle;
}

// Every app this file opened, so the cleanup closes all of them: a test that boots its own app
// after the shared one would otherwise leave the first running and the process hanging at exit.
const APPS = [];
async function closeAll() {
  for (const a of APPS.splice(0)) {
    try {
      await a.close();
    } catch (e) {
      /* already gone */
    }
  }
}

module.exports = { test, assert, boot, closeAll, skip, GAME, sleep, get, ROOT };
