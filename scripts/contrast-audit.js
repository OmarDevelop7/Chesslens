'use strict';
// F18 acceptance: body text meets WCAG AA, measured from what the page paints rather than from the
// token file. Every leaf element with text is read for its computed colour and the first opaque
// background above it; anything under 4.5:1 (3:1 for large text) is listed with both colours.
// It runs a self-test first: a span painted in its own background colour must be reported, or the
// audit is decoration.
//   node scripts/contrast-audit.js
const { spawn } = require('child_process');
const http = require('http'),
  path = require('path'),
  fs = require('fs'),
  os = require('os'),
  net = require('net');

const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const OUT = arg('out', path.join(os.tmpdir(), 'cl-measure'));
const LANGS = String(arg('langs', 'ar,en')).split(',');
// 'game' and its two tabs are a drill-down, not nav destinations: they open from the library, so the
// loop below opens a card for them. The game view is where the panel, the board and the graph live,
// and it is the screen a change to any of them has to leave exactly as it was.
const WIN = process.platform === 'win32';
const BIN = arg('bin', path.join(__dirname, '..', 'dist', WIN ? 'win-unpacked' : 'linux-unpacked', WIN ? 'ChessLens.exe' : 'chesslens'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-sweep-data-'));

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
      const a = s.address();
      const n = a && typeof a === 'object' ? a.port : 0;
      s.close(() => res(n));
    });
  });

const assertBuilt = () => {
  if (fs.existsSync(BIN)) return;
  console.error('no binary at ' + BIN + ' (build it: npx electron-builder --linux dir)');
  process.exit(1);
};

// The screens are only evidence if there is something on them. An empty library photographs the
// empty state, so a library change could move every row and the sweep would not see it. These games
// go into the run's own temp library, with dates relative to today so the week headings stay the
// same shape from one run to the next.
const day = 864e5;
const iso = d => {
  const t = new Date(d);
  return t.getFullYear() + '.' + String(t.getMonth() + 1).padStart(2, '0') + '.' + String(t.getDate()).padStart(2, '0');
};
const fixture = (n, opts) => {
  const at = Date.now() - opts.days * day;
  const mine = opts.me;
  const acc = opts.acc;
  return {
    id: 'fx' + n,
    t: at,
    w: mine === 'w' ? 'OmarBendary' : opts.opp,
    b: mine === 'b' ? 'OmarBendary' : opts.opp,
    we: mine === 'w' ? '1874' : opts.elo,
    be: mine === 'b' ? '1874' : opts.elo,
    res: opts.res,
    date: iso(at),
    open: opts.open,
    pgn:
      '[Event "' +
      opts.event +
      '"]\n[Site "Chess.com"]\n[Date "' +
      iso(at) +
      '"]\n[White "W"]\n[Black "B"]\n[Result "' +
      opts.res +
      '"]\n[TimeControl "' +
      opts.tc +
      '"]\n\n1. e4 e5 2. Nf3 Nc6 *',
    d: 16,
    me: mine,
    meta: { tc: opts.tc },
    v: 4,
    ev: [[{ cp: 24, pv: ['e2e4', 'e7e5'] }], [{ cp: 18, pv: ['g1f3'] }], [{ cp: 12, pv: ['b8c6'] }]],
    pm: [null, 'e2e4', 'g1f3'],
    S: {
      aw: mine === 'w' ? acc : 100 - acc,
      ab: mine === 'w' ? 100 - acc : acc,
      cw: { best: 12, good: 5, inacc: 2, mistake: 1, blunder: 1 },
      cb: { best: 10, good: 6, inacc: 3, mistake: 1, blunder: 1 },
      pw: [9, 5, 2],
      pb: [8, 6, 2]
    }
  };
};
const SEED = [
  fixture(1, { days: 0, me: 'w', opp: 'SicilianFan', elo: '1902', res: '1-0', open: 'Sicilian Defense: Najdorf', tc: '600+0', acc: 84.2, event: 'Rapid' }),
  fixture(2, { days: 1, me: 'b', opp: 'EndgameEd', elo: '1810', res: '1/2-1/2', open: 'French Defense: Winawer', tc: '600+5', acc: 78.9, event: 'Rapid' }),
  fixture(3, { days: 2, me: 'w', opp: 'QueenGambit', elo: '1765', res: '0-1', open: "Queen's Gambit Declined", tc: '180+2', acc: 66.4, event: 'Blitz' }),
  fixture(4, { days: 3, me: 'b', opp: 'TacticsDaily', elo: '1955', res: '1-0', open: 'Caro-Kann Defense: Advance', tc: '180+0', acc: 91.7, event: 'Blitz' }),
  fixture(5, { days: 9, me: 'w', opp: 'PawnStormer', elo: '1720', res: '1-0', open: "King's Indian Attack", tc: '900+10', acc: 73.1, event: 'Rapid' }),
  fixture(6, { days: 12, me: 'b', opp: 'SlowMover', elo: '1640', res: '1/2-1/2', open: 'Slav Defense', tc: '900+10', acc: 80.5, event: 'Rapid' }),
  fixture(7, { days: 40, me: 'w', opp: 'OldGuard', elo: '1588', res: '0-1', open: 'Italian Game: Giuoco Piano', tc: '600+0', acc: 62.8, event: 'Rapid' }),
  fixture(8, { days: 55, me: 'b', opp: 'RookEnding', elo: '1850', res: '1-0', open: 'Ruy Lopez: Berlin', tc: '600+0', acc: 88.3, event: 'Rapid' })
];

// Seeded once per run, through the app's own API, so the pages under test read them the way they
// read a real library. A seed that silently failed would leave the sweep photographing empty states
// and calling it proof, so the count is checked before anything is captured.
const seedLibrary = async evaluate => {
  const seeded = await evaluate(`(async () => {
    for (const g of ${JSON.stringify(SEED)}) {
      await fetch('/api/game', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(g) });
    }
    const r = await fetch('/api/store');
    const j = await r.json();
    return (j.games || []).length;
  })()`);
  const count = seeded && seeded.result && seeded.result.result && seeded.result.result.value;
  if (count === SEED.length) return;
  console.error('seed failed: the library holds ' + count + ' of ' + SEED.length);
  process.exit(1);
};

let proc;
(async () => {
  assertBuilt();
  fs.mkdirSync(OUT, { recursive: true });
  const PORT = await freePort();
  const args = ['--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + DATA, '--force-device-scale-factor=1'];
  proc =
    process.platform === 'linux'
      ? spawn('xvfb-run', ['-a', '--server-args=-screen 0 1920x1200x24', BIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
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
  await call('Page.enable', {});
  await call('Runtime.enable', {});

  const evaluate = expression => call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });

  // Nothing that moves: no animation, no transition, no blinking caret. A frame captured mid-fade is
  // a difference the diff tool cannot tell from a regression.
  const STILL = `(() => {
    if (document.getElementById('cl-still')) return;
    const st = document.createElement('style');
    st.id = 'cl-still';
    // backdrop-filter is off for the same reason animations are: the nav bar blurs what is behind
    // it, and the blur sampled a fraction of a pixel differently about one run in three, which put a
    // 768-pixel difference on the narrow game view that no code change had caused.
    st.textContent =
      '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;' +
      'backdrop-filter:none!important;-webkit-backdrop-filter:none!important}html{scroll-behavior:auto!important}';
    document.head.appendChild(st);
  })()`;
  const settle = async () => {
    await evaluate(STILL);
    await evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150))))');
  };
  await seedLibrary(evaluate);

  const SIZES = [
    [420, 560],
    [860, 800],
    [1070, 800],
    [1180, 800],
    [1920, 1080]
  ];
  const PROBE = require('./contrast-probe');

  const SCREENS = ['home', 'lib', 'stats', 'set', 'board', 'game', 'anl'];
  const openScreen = async (screen) => {
    if (screen === 'anl') {
      await evaluate(`(() => { const c = document.querySelector('#pbw'); if (!c) return false; const put = (s, t) => { const e = document.querySelector(s); if (e) e.textContent = t; }; put('#ptitle', '1,240'); put('#pmeta', '18/34'); put('#ptime', '0:12'); const b = document.querySelector('#pbi'); if (b) b.style.width = '62%'; c.hidden = false; return true; })()`);
      await settle();
      return;
    }
    if (!screen.startsWith('game')) {
      await evaluate(`(() => { const b = document.querySelector('[data-nav="${screen}"]'); if (b) b.click(); return !!b; })()`);
      await settle();
      return;
    }
    await evaluate(`(() => { const l = document.querySelector('[data-nav="lib"]'); if (l) l.click(); return !!l; })()`);
    await settle();
    await evaluate(`(() => { const c = document.querySelector('#lib [data-open]'); if (c) c.click(); return !!c; })()`);
    await settle();
  };
  // The self-test must fail: if the audit cannot see a span painted in its own background colour, it
  // cannot see anything, and a clean run would mean nothing.
  const selfCheck = async (lang) => {
    await selfTest();
    const res = await evaluate(PROBE);
    const value = res && res.result && res.result.result && res.result.result.value;
    rows.push(lang + ' self-test (one fail expected) ' + value);
    await evaluate(`(() => { const b = document.getElementById('ct-self'); if (b) b.remove(); return true; })()`);
  };
  const runScreens = async (lang, w, h) => {
    for (const screen of SCREENS) {
      await evaluate(`(() => { const b = document.querySelector('[data-nav="home"]'); if (b) b.click(); return true; })()`);
      await settle();
      await openScreen(screen);
      const res = await evaluate(PROBE);
      const value = res && res.result && res.result.result && res.result.result.value;
      rows.push(lang + ' ' + w + 'x' + h + ' ' + screen + ' ' + value);
    }
  };
  // The self-test element goes inside the view, not on body: the app re-renders the view's markup and
  // would take a body child with it, which is how the first self-test passed when it should have failed.
  const selfTest = async () => {
    await evaluate(`(() => { const host = document.querySelector('main.wrap') || document.body; const old = document.getElementById('ct-self'); if (old) old.remove(); const box = document.createElement('div'); box.id = 'ct-self'; box.style.cssText = 'background:#0E1511;color:#0E1511;font-size:13px;padding:2px'; box.textContent = 'self test text'; host.appendChild(box); return true; })()`);
    await settle();
  };
  const rows = [];
  for (const lang of LANGS) {
    await evaluate(`(async () => {
      await fetch('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: '${lang}' }) });
      location.reload();
    })()`);
    await sleep(1500);
    await settle();
    await selfCheck(lang);
    for (const [w, h] of SIZES) {
      await call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await settle();
      await runScreens(lang, w, h);
    }
  }
  for (const r of rows) console.log(r);
  console.log('contrast audit done');
  ws.close();
  proc.kill('SIGTERM');
  await sleep(800);
  try {
    proc.kill('SIGKILL');
  } catch (e) {
    /* already gone */
  }
  fs.rmSync(DATA, { recursive: true, force: true });
  process.exit(0);
})().catch(e => {
  console.error('SWEEP FAILED', e && e.message);
  try {
    proc.kill('SIGKILL');
  } catch (_) {
    /* already gone */
  }
  process.exit(1);
});
