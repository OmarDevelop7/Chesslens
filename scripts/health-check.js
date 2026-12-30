#!/usr/bin/env node
'use strict';
/* eslint-disable no-undef, complexity, max-lines-per-function, max-depth, max-params */
/* A diagnostic harness, not app code: most of what it does is hand expressions to the page through
 * Runtime.evaluate, where `document`, `fetch` and friends are the page's globals and not Node's, and
 * its groups are long by nature. The rules it disables here would be counting the strings it sends. */
/* ChessLens health check — drives the REAL app (Electron, not a test double) and fails loudly.
 *
 *   node scripts/health-check.js --bin "dist/win-unpacked/ChessLens.exe"      # the packaged app (best)
 *   node scripts/health-check.js --dev                                         # `electron .` from the repo root
 *   node scripts/health-check.js --electron <electron binary> --root <repo>    # an unpackaged copy with a chosen Electron
 *   options: --only import,keys,motion,layout,library   --max-layout 0   --shots out/shots   --json out/health.json
 *
 * Why this exists: unit tests with fakes passed while the real app could not import a game (Electron's
 * net.fetch throws on redirect:'manual'), had dead keyboard shortcuts under an Arabic layout, and went
 * completely still when Windows had "Animation effects" off. Each check below reproduces one of those in the
 * running app. Exit code 1 if any check fails, so it can gate a commit and a release.
 *
 * Linux without a display: it re-runs itself under xvfb-run automatically if it is installed.
 */
/* eslint-disable max-lines -- the gate is one file on purpose: it is read as a whole, run by hand
   and by CI, and the checks share the launch and the page helpers. It is over 300 lines because it
   covers nine areas of the app, not because any one check is long. */
const { spawn, spawnSync } = require('child_process');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); if (i < 0) return d; const v = argv[i + 1]; return v && !v.startsWith('--') ? v : true; };
const BIN = opt('bin', ''), ELECTRON = opt('electron', ''), DEV = !!opt('dev', false), ROOT = path.resolve(opt('root', process.cwd()));
const ONLY = String(opt('only', 'library,import,errors,keys,motion,layout,console,settings')).split(',');
const MAX_LAYOUT = Number(opt('max-layout', 0)), SHOTS = opt('shots', ''), JSON_OUT = opt('json', '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (!BIN && !DEV && !ELECTRON) { console.error('usage: health-check.js --bin <packaged executable> | --dev [--root <repo>]'); process.exit(2); }

// Linux with no DISPLAY: relaunch under xvfb-run once.
if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.CL_HC_XVFB) {
  const r = spawnSync('xvfb-run', ['-a', '--server-args=-screen 0 1400x1000x24', process.execPath, __filename, ...argv], { stdio: 'inherit', env: { ...process.env, CL_HC_XVFB: '1' } });
  process.exit(r.status === null ? 2 : r.status);
}

/* ---------- two stand-ins for chess.com and lichess, with a switch that makes them redirect first ---------- */
function startMock() {
  /** @type {{redirect:boolean, fail:boolean, rate:number, hits:{url:string|undefined, ua:string}[]}} */
  const M = { redirect: false, fail: false, rate: 0, hits: [] };
  // The server's own port, once it is listening: address() is null before that and a pipe name
  // when it is not TCP, so the number is read through one place instead of at each call site.
  const port = () => { const a = srv.address(); return a && typeof a === 'object' ? a.port : 0; };
  const srv = http.createServer((q, s) => {
    const u = new URL(q.url || '/', 'http://x'); const base = 'http://127.0.0.1:' + port();
    M.hits.push({ url: q.url, ua: String(q.headers['user-agent'] || '') });
    const send = (o, ct = 'application/json') => { s.writeHead(200, { 'content-type': ct }); s.end(typeof o === 'string' ? o : JSON.stringify(o)); };
    // A throttle, once, to prove the import retries it instead of ending.
    if (M.rate > 0 && /\/api\/games\/user\//.test(u.pathname)) { M.rate--; s.writeHead(429, { 'retry-after': '1', 'content-type': 'application/json' }); s.end('{}'); return; }
    // R3: a host that refuses, so the page's own error surface can be read off the screen.
    if (M.fail && /\/games\/archives|\/api\/games\/user\//.test(u.pathname)) { s.writeHead(403, { 'content-type': 'application/json' }); s.end('{"message":"forbidden"}'); return; }
    const hop = () => { if (M.redirect && !u.searchParams.get('r')) { s.writeHead(301, { location: base + u.pathname + (u.search ? u.search + '&r=1' : '?r=1') }); s.end(); return true; } return false; };
    // White's name is forty characters on purpose: the imported-games row has to shorten the name
    // and keep the rating beside it, and a fixture with short names never shows whether it does.
    const pgn = n => `[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2026.12.1${n}"]\n[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n[WhiteElo "1500"]\n[BlackElo "1480"]\n[TimeControl "600"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0`;
    if (/^\/pub\/player\/[^/]+\/games\/archives$/.test(u.pathname)) { if (hop()) return; return send({ archives: [base + u.pathname.replace('/archives', '/2026/12')] }); }
    if (/^\/pub\/player\/[^/]+\/games\/2026\/12$/.test(u.pathname)) { if (hop()) return; return send({ games: [1, 2, 3].map(n => ({ url: base + '/game/live/' + n, pgn: pgn(n), time_control: '600', time_class: 'rapid', rules: 'chess', end_time: 1797000000 + n, white: { username: 'alexander_the_great_player_of_chess_2026', rating: 1500, result: 'win' }, black: { username: 'bob', rating: 1480, result: 'resigned' } })) }); }
    if (/^\/pub\/player\/[^/]+\/stats$/.test(u.pathname)) return send({ chess_rapid: { last: { rating: 1500 }, best: { rating: 1550 }, record: { win: 10, loss: 5, draw: 1 } } });
    if (/^\/pub\/player\/[^/]+$/.test(u.pathname)) return send({ username: 'alice', country: 'https://api.chess.com/pub/country/EG' });
    if (/^\/api\/games\/user\//.test(u.pathname)) { if (hop()) return; return send([1, 2].map(n => JSON.stringify({ id: 'lg' + n, variant: 'standard', speed: 'blitz', status: 'mate', createdAt: 1797000000000 + n, winner: 'white', clock: { initial: 300, increment: 3 }, opening: { name: 'Italian Game' }, players: { white: { user: { name: 'alice' }, rating: 1600 }, black: { user: { name: 'bob' }, rating: 1580 } }, pgn: pgn(n) })).join('\n'), 'application/x-ndjson'); }
    if (/^\/api\/user\//.test(u.pathname)) return send({ username: 'alice', perfs: { blitz: { rating: 1600, games: 50 } }, count: { win: 30, loss: 20, draw: 5, all: 55 } });
    s.writeHead(404); s.end('{}');
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res({ srv, M, base: 'http://127.0.0.1:' + port() })));
}

/* ---------- launch the real app and talk to it over the DevTools protocol ---------- */
async function launch(env) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-health-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const flags = ['--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--force-device-scale-factor=1'];
  if (process.platform === 'linux' && process.getuid && process.getuid() === 0) flags.push('--no-sandbox');
  let cmd, args;
  if (BIN) { cmd = path.resolve(BIN); args = flags; } else { cmd = ELECTRON ? path.resolve(ELECTRON) : require(path.join(ROOT, 'node_modules', 'electron')); args = [ROOT, ...flags]; }
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env }, detached: process.platform !== 'win32' });
  let log = ''; child.stdout.on('data', c => (log += c)); child.stderr.on('data', c => (log += c));
  const pid = child.pid || 0;
  const kill = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']); else process.kill(-pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (x) { /* gone */ } } };
  const get = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => (d += c)); r.on('end', () => res(d)); }).on('error', rej));
  /** @type {any} */ let target = null;
  for (let i = 0; i < 90 && !target; i++) { await sleep(500); try { target = JSON.parse(await get('http://127.0.0.1:' + port + '/json/list')).find(t => t.type === 'page' && /127\.0\.0\.1:\d+\/index\.html/.test(t.url)); } catch (e) { /* not up yet */ } }
  if (!target) { kill(); throw new Error('the app never showed its page.\n' + log.slice(-1200)); }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let id = 1; const pending = new Map(); const events = [];
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) events.push(m); });
  const call = (method, params = {}) => new Promise(res => { const n = id++; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  await call('Runtime.enable'); await call('Page.enable');
  const ev = async x => { const r = await call('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) { const d = r.result.exceptionDetails; throw new Error('page: ' + ((d.exception && d.exception.description) || d.text)); } return r.result && r.result.result && r.result.result.value; };
  const until = async (x, what, ms = 15000) => { const t = Date.now() + ms; while (Date.now() < t) { try { if (await ev(x)) return true; } catch (e) { /* retry */ } await sleep(150); } throw new Error('timed out waiting for ' + what); };
  await until("!!document.querySelector('#appnav')", 'the app shell', 40000);
  const api = async (p, init) => { init = init || {}; const h = { 'content-type': 'application/json', ...(init.headers || {}) }; const raw = await ev(`(()=>{const m=document.querySelector('meta[name=cl-token]');const h=${JSON.stringify(h)};if(m&&m.content&&m.content!=='%%TOKEN%%')h['x-cl-token']=m.content;return fetch(${JSON.stringify(p)},Object.assign(${JSON.stringify({ method: init.method, body: init.body })},{headers:h})).then(async r=>JSON.stringify({s:r.status,t:await r.text()}))})()`); return JSON.parse(raw); };
  const press = async (key, code, vk, mods = 0) => { const text = mods ? undefined : (key.length === 1 ? key : undefined); await call('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods, text }); await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods }); await sleep(260); };
  const shot = async f => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const r = await call('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, f), Buffer.from(r.result.data, 'base64')); };
  const nav = async to => { await ev(`document.querySelector('[data-nav=${to}]').click()`); await sleep(520); };
  const close = async () => { try { ws.close(); } catch (e) { /* closed */ } kill(); await sleep(700); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* locked */ } };
  return { call, ev, until, api, press, shot, nav, close, events, profile, log: () => log };
}

/* ---------- wait for the motion to finish, so the sample is about the layout ----------
 * The detector measures rectangles, and a rectangle is the layout only once the motion that moves it
 * has finished. Every screen arrives with a rise and a stagger, and the sample was taken a fixed 420ms
 * after the resize whatever was still running: the same commit then read 0, 14 and 36 depending on how
 * far the entrances had got. This waits for every animation with a finite number of iterations, then
 * for a few frames, and returns how many endless ones are still running (a spinner, a loop) so the
 * report can say what was left moving. */
const SETTLE = `(async () => {
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  for (let i = 0; i < 80; i++) {
    const running = document.getAnimations().filter(a => {
      if (a.playState !== 'running' && a.playState !== 'pending') return false;
      const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
      return !t || t.iterations !== Infinity;
    });
    if (!running.length) break;
    await new Promise(r => setTimeout(r, 40));
  }
  await frame(); await frame(); await frame();
  return document.getAnimations().filter(a => a.playState === 'running').length;
})()`;

/* ---------- the layout detector: runs inside the page ---------- */
const DETECT = `(() => {
  const view = [...document.querySelectorAll('[id^=v-]')].find(e => !e.hidden && e.offsetParent !== null);
  if (!view) return { total: 0, issues: [], err: 'no visible view' };
  const vis = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && c.display !== 'none' && +c.opacity > 0.05; };
  const d = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
  const out = []; const els = [...view.querySelectorAll('*')].filter(vis);
  for (const e of els) { if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; const c = getComputedStyle(e); if (c.display === 'inline') continue;
    if (e.scrollWidth > e.clientWidth + 2 && c.textOverflow !== 'ellipsis') out.push({ k: 'text-cut-sideways', el: d(e), text: e.textContent.trim().slice(0, 28) });
    if (e.scrollHeight > e.clientHeight + 3 && /hidden|clip/.test(c.overflowY)) out.push({ k: 'text-cut-vertically', el: d(e), text: e.textContent.trim().slice(0, 28) }); }
  // What is painted, not what the text would be if nothing clipped it. A name shortened with an
  // ellipsis still reports a range as wide as the whole name, so measuring that counted a row that
  // shortens correctly as sliced text and as overlapping the label beside it. Each rect is cut down
  // to the nearest ancestor that clips; the original is kept, so text cut by an ancestor without an
  // ellipsis is still reported.
  const rects = []; const tw = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
  const paint = (q, p) => {
    let v = { left: q.left, right: q.right, top: q.top, bottom: q.bottom }, shortened = false;
    // From the text's own parent: the box that shortens a name is usually the element the text is
    // written in, and starting at its parent measured the whole name and called it an overlap.
    for (let a = p; a && a !== view.parentElement; a = a.parentElement) {
      const c = getComputedStyle(a);
      if (!/hidden|clip/.test(c.overflowX) && !/hidden|clip/.test(c.overflowY)) continue;
      const ar = a.getBoundingClientRect();
      v = { left: Math.max(v.left, ar.left), right: Math.min(v.right, ar.right), top: Math.max(v.top, ar.top), bottom: Math.min(v.bottom, ar.bottom) };
      shortened = c.textOverflow === 'ellipsis';
      break;
    }
    v.width = Math.max(0, v.right - v.left); v.height = Math.max(0, v.bottom - v.top);
    // A cell that shortens its text with an ellipsis is doing its job: the sliver the clamp leaves in
    // RTL is the ellipsis itself, not a name painted nowhere.
    return { v, shortened, clipped: !shortened && (v.width <= 3 || v.height <= 3) };
  };
  for (let n; (n = tw.nextNode());) { if (!n.textContent.trim()) continue; const p = n.parentElement; if (!p || !vis(p)) continue; const dt = p.closest('details'); if (dt && !dt.open && !p.closest('summary')) continue; const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) { if (!(q.width > 3 && q.height > 3)) continue; const { v, shortened, clipped } = paint(q, p);
      // Text with a box of its own that is painted nowhere is not "nothing to measure": it is a row
      // whose column collapsed, and every name in it is unreadable. That is its own defect.
      if (clipped) { out.push({ k: 'text-clipped-away', text: n.textContent.trim().slice(0, 24), el: d(p), box: Math.round(q.width) + 'x' + Math.round(q.height) }); continue; }
      if (v.width > 3 && v.height > 3) rects.push({ p, q: v, o: q, shortened, t: n.textContent.trim().slice(0, 24) }); } }
  const seen = new Set();
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const a = rects[i], b = rects[j]; if (a.p === b.p || (a.p.contains(b.p) && a.p.childNodes.length === 1)) continue;
    const ix = Math.min(a.q.right, b.q.right) - Math.max(a.q.left, b.q.left), iy = Math.min(a.q.bottom, b.q.bottom) - Math.max(a.q.top, b.q.top);
    if (ix > 2 && iy > 4 && ix * iy > 0.25 * Math.min(a.q.width * a.q.height, b.q.width * b.q.height)) { const key = a.t + '|' + b.t; if (!seen.has(key)) { seen.add(key); out.push({ k: 'text-over-text', a: a.t + ' [' + d(a.p) + ']', b: b.t + ' [' + d(b.p) + ']' }); } } }
  for (const e of els) { const r = e.getBoundingClientRect(); if ((r.right > innerWidth + 2 || r.left < -2) && !e.closest('[style*="overflow"],.scroll,.hs,.tabs')) { const t = e.textContent.trim().slice(0, 20); if (t && e.children.length < 3) out.push({ k: 'outside-window', el: d(e), text: t }); } }
  for (const e of view.querySelectorAll('button, .bt, [role=button]')) { if (!vis(e)) continue; const tn = [...e.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()) || (e.querySelector('span') && e.querySelector('span').firstChild); if (!tn || tn.nodeType !== 3) continue; const rg = document.createRange(); rg.selectNodeContents(tn); const q = rg.getBoundingClientRect(), r = e.getBoundingClientRect(); const dy = (q.top + q.height / 2) - (r.top + r.height / 2); if (Math.abs(dy) > 3 && r.height > 20) out.push({ k: 'label-not-centred', el: d(e), text: tn.textContent.trim().slice(0, 18), offBy: Math.round(dy) + 'px' }); }
  for (const x of rects) { if (x.shortened || getComputedStyle(x.p).textOverflow === 'ellipsis') continue; for (let a = x.p; a && a !== view.parentElement; a = a.parentElement) { const c = getComputedStyle(a); if (/hidden|clip/.test(c.overflowX)) { const ar = a.getBoundingClientRect(); if (x.o.right > ar.right + 1.5 || x.o.left < ar.left - 1.5) { out.push({ k: 'text-sliced-by-ancestor', text: x.t, el: d(x.p), clippedBy: d(a) }); break; } } } }
  const big = rects.filter(x => parseFloat(getComputedStyle(x.p).fontSize) >= 20).sort((a, b) => a.q.top - b.q.top);
  for (const x of big) { if (/[\\d.,%+\\-\u2212:\\s\u00b7\\/]+$/.test(x.t)) continue; const below = rects.filter(y => y.p !== x.p && y.q.top >= x.q.bottom - 1 && y.q.top - x.q.bottom < 400 && y.q.left < x.q.right && y.q.right > x.q.left).sort((a, b) => a.q.top - b.q.top)[0]; if (below && below.q.top - x.q.bottom < 4 && parseFloat(getComputedStyle(below.p).fontSize) < parseFloat(getComputedStyle(x.p).fontSize)) out.push({ k: 'no-air-under-heading', heading: x.t, next: below.t, gap: Math.round(below.q.top - x.q.bottom) + 'px' }); }
  const sk = new Set(), dd = []; for (const o of out) { const k = JSON.stringify(o); if (!sk.has(k)) { sk.add(k); dd.push(o); } }
  return { view: view.id, total: dd.length, issues: dd.slice(0, 12) };
})()`;

/* ---------- the real hosts, not a mock ----------
 * Everything above points the app at a mock over plain HTTP (CL_UP_CHESSCOM / CL_UP_LICHESS), which
 * answers in microseconds and never does a TLS handshake, uses the system proxy or touches the OS
 * certificate store. That is why 4.2.1 could pass the whole gate and still fail every import on a
 * real Windows machine with net::ERR_FAILED: the check could not reach the failure. This mode asks
 * the real hosts through the app's own net layer, and it is the check that would have caught it.
 *   node scripts/health-check.js --bin <packaged executable> --real-net
 */
async function realNet() {
  const app = await launch({});
  try {
    const nc = await app.api('/api/netcheck');
    /** @type {any} */
    let j = {};
    try {
      j = JSON.parse(nc.t);
    } catch (e) {
      /* not json: the status line below carries it */
    }
    const one = k => nc.s === 200 && !!(j[k] && j[k].ok === true);
    const said = k => (one(k) ? 'OK' : 'FAILED' + (j[k] && j[k].code ? ' (' + j[k].code + ')' : ''));
    const detail = nc.s === 200 ? 'chess.com ' + said('chesscom') + ', lichess ' + said('lichess') : 'status ' + nc.s + ' ' + String(nc.t).slice(0, 140);
    rec('net', "the real chess.com and lichess answer through the app's own net layer", one('chesscom') && one('lichess'), detail);
  } catch (e) {
    rec('net', 'the real hosts could not be asked', false, String(e.message).split('\n')[0].slice(0, 160));
  } finally {
    await app.close();
  }
  const failed = results.filter(r => r.ok === false);
  console.log(`\n${results.length} checks: ${results.filter(r => r.ok === true).length} passed, ${failed.length} FAILED`);
  process.exit(failed.length ? 1 : 0);
}

/* ---------- the report ---------- */
const results = [];
const rec = (group, name, ok, detail, level) => { const st = ok === true ? true : level === 'warn' ? 'warn' : false; results.push({ group, name, ok: st, detail: detail || '' }); console.log(`${st === true ? '  PASS' : st === 'warn' ? '  WARN' : '  FAIL'}  ${group}: ${name}${detail ? '  — ' + detail : ''}`); };
const game = (i, name) => { const day = 86400000, now = Date.now(); const [w, b] = name; const res = ['1-0', '0-1', '1/2-1/2'][i % 3];
  const pgn = ['[Event "Rated Blitz game"]', '[Site "https://lichess.org/abcd1234"]', `[White "${w}"]`, `[Black "${b}"]`, `[Result "${res}"]`, '[WhiteElo "1802"]', '[BlackElo "1771"]', '[TimeControl "300+3"]', `[Date "${new Date(now - i * 2 * day).toISOString().slice(0, 10).replace(/-/g, '.')}"]`, '', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Bg5 h6 8. Bh4 g5 9. Bg3 Bg4 10. h3 Bxf3 11. Qxf3 Nd4 12. Qd1 *'].join('\n');
  return { id: 'g' + i, t: now - i * 2 * day, w, b, we: String(1500 + i * 17), be: String(1400 + i * 11), res, date: new Date(now - i * 2 * day).toISOString().slice(0, 10).replace(/-/g, '.'), open: ['Italian Game', 'Sicilian Defense: Najdorf Variation, English Attack', "Queen's Gambit Declined", 'Ruy Lopez'][i % 4], pgn, d: 18, meta: {}, v: 4,
    ev: Array.from({ length: 24 }, (_, k) => [{ cp: (k % 7) * 15 - 20, pv: ['e2e4'] }]), pm: Array.from({ length: 24 }, () => null), S: { aw: 60 + i, ab: 55 + i, cw: { best: 5, good: 3, inaccuracy: 2, mistake: 1, blunder: i % 3 }, cb: { best: 4, good: 4, inaccuracy: 1, mistake: 2, blunder: 1 }, pw: [0, 1, 0], pb: [1, 0, 0] } }; };
const NAMES = [['thibault', 'anatolii50'], ['MagnusCarlsen', 'Hikaru'], ['عمر_بندارى', 'DrNykterstein'], ['alice_with_a_very_long_username', 'bob'], ['x', 'y']];

async function main() {
  if (argv.includes('--real-net')) return realNet();
  const mock = await startMock();
  const app = await launch({ CL_UP_CHESSCOM: mock.base, CL_UP_LICHESS: mock.base });
  const want = g => ONLY.includes(g);
  try {
    // seed a realistic library through the app's own API
    for (let i = 0; i < 14; i++) await app.api('/api/game', { method: 'PUT', body: JSON.stringify(game(i, NAMES[i % NAMES.length])) });
    await app.ev('location.reload()'); await sleep(2200); await app.until("!!document.querySelector('#appnav')", 'reload');

    if (want('library')) try {
      console.log('\n[library]');
      const st = await app.api('/api/store'); let n = 0; try { n = JSON.parse(st.t).games.length; } catch (e) { /* bad json */ }
      rec('library', 'store lists the saved games', st.s === 200 && n === 14, `status ${st.s}, ${n}/14 games`);
      const g0 = await app.api('/api/game?id=g0'); rec('library', 'a saved game can be read back (decrypts)', g0.s === 200 && /"pgn"/.test(g0.t), `status ${g0.s}`);
      await app.nav('lib'); const cards = await app.ev("document.querySelectorAll('.lcbtn').length"); rec('library', 'the library screen draws a card per game', cards >= 14, `${cards} cards`);
      await app.ev("document.querySelector('[data-open=g0]').click()");
      let opened = true; try { await app.until("!document.querySelector('#v-game').hidden && !!document.querySelector('#bd1 .sq')", 'the game screen', 15000); } catch (e) { opened = false; }
      rec('library', 'clicking a card opens the game with a board', opened);
    } catch (e) { rec('library', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }

    if (want('import')) try {
      console.log('\n[import — against two local stand-ins for chess.com and lichess]');
      await app.nav('home');
      for (const redirect of [false, true]) {
        mock.M.redirect = redirect; mock.M.hits.length = 0;
        for (const [site, label] of [['l', 'lichess'], ['c', 'chess.com']]) {
          const r = await app.api(`/api/import?site=${site}&user=alice`); let k = 0; try { k = JSON.parse(r.t).games.length; } catch (e) { /* error body */ }
          rec('import', `${label}${redirect ? ' (the host answers with a redirect first)' : ''}`, r.s === 200 && k > 0, r.s === 200 ? `${k} games` : `status ${r.s} ${r.t.slice(0, 90)}`);
        }
      }
      // A throttle on the one call lichess needs: the import has to retry it, not end.
      mock.M.redirect = false; mock.M.rate = 1; mock.M.hits.length = 0;
      const rl = await app.api('/api/import?site=l&user=alice'); let rlk = 0; try { rlk = JSON.parse(rl.t).games.length; } catch (e) { /* error body */ }
      rec('import', 'a lichess 429 is retried, not turned into a failed import', rl.s === 200 && rlk > 0, rl.s === 200 ? `${rlk} games after one 429` : `status ${rl.s} ${rl.t.slice(0, 90)}`);
      mock.M.rate = 0;
      const uas = mock.M.hits.map(h => h.ua); const ua = uas[0] || '';
      rec('import', 'the User-Agent names the real app version (not 0.0.0)', /^ChessLens\/(?!0\.0\.0)\d+\.\d+\.\d+/.test(ua), ua.slice(0, 60) || '(no request seen)');
      await app.ev("document.querySelector('#iuser').value='alice'; document.querySelector('#iuser').dispatchEvent(new Event('input',{bubbles:true}))");
      await app.ev("document.querySelector('#igo').click()");
      let rows = 0; try { await app.until("document.querySelectorAll('#gl .gr > *').length > 0", 'imported rows', 12000); rows = await app.ev("document.querySelectorAll('#gl .gr > *').length"); } catch (e) { /* none */ }
      rec('import', 'typing a username and pressing Fetch shows the games on screen', rows > 0, rows ? `${rows} rows` : (await app.ev("(document.querySelector('#gl')||{}).textContent").then(t => String(t).trim().slice(0, 80))));
      await app.shot('import.png');
    } catch (e) { rec('import', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }

    if (want('errors')) try {
      console.log('\n[errors - a failing import has to say why]');
      await app.nav('home');
      mock.M.redirect = false; mock.M.fail = true;
      await app.ev("document.querySelector('#iuser').value='alice'; document.querySelector('#iuser').dispatchEvent(new Event('input',{bubbles:true}))");
      await app.ev("document.querySelector('#igo').click()");
      let boxed = true; try { await app.until("!!document.querySelector('#impdet')", 'the error box', 12000); } catch (e) { boxed = false; }
      const sentence = String(await app.ev("(document.querySelector('.st-rule .sm')||{}).textContent||''")).trim();
      const tech = String(await app.ev("(document.querySelector('#imptech')||{}).textContent||''")).trim();
      // 6888585 deleted the Copy button from this card on purpose; the technical line is selectable
      // text now. What the gate checks is the design that ships - the line is on screen, and a person
      // can select it - not a button that is gone.
      const techSel = await app.ev("(()=>{const d=document.querySelector('#impdet');if(d)d.open=true;const e=document.querySelector('#imptech');if(!e)return null;const c=getComputedStyle(e),r=e.getBoundingClientRect();return {us:String(c.userSelect||c.webkitUserSelect||''),w:Math.round(r.width),h:Math.round(r.height),n:(e.textContent||'').trim().length}})()");
      rec('errors', 'a failed import shows a sentence a person can act on, not the code', boxed && sentence.length > 10 && !/^(blocked|upstream|network|rate_limited)$/.test(sentence), sentence.slice(0, 90));
      rec('errors', 'the technical line carries the status, the code and the host', /HTTP \d{3}/.test(tech) && /chess\.com/.test(tech), tech.slice(0, 120));
      rec('errors', 'the technical line is on screen as selectable text', !!techSel && techSel.w > 40 && techSel.h > 6 && techSel.n > 10 && techSel.us !== 'none', techSel ? techSel.n + ' chars, user-select ' + (techSel.us || 'default') + ', ' + techSel.w + 'x' + techSel.h : 'no #imptech');
      // The card's whole point is that it can be tried again, and the Copy button came out of the same
      // card: the retry has to still be wired to the import. Asking the mock whether it was asked
      // again is the check that does not depend on what the list already holds.
      mock.M.hits.length = 0;
      const retried = await app.ev("(()=>{const b=document.querySelector('#impagain');if(!b)return false;b.click();return true})()");
      let asked = 0; try { await app.until('true', 'the retry', 10); for (let i = 0; i < 40 && !asked; i++) { asked = mock.M.hits.length; if (!asked) await sleep(250); } } catch (e) { /* none */ }
      rec('errors', 'the retry button on that card asks the host again', retried === true && asked > 0, retried ? asked + ' request(s) after the retry' : 'no #impagain');
      mock.M.fail = false;
      // The same question the reader asks after that box: can this machine reach the hosts at all?
      const nc = await app.api('/api/netcheck'); let ncj = {}; try { ncj = JSON.parse(nc.t); } catch (e) { /* not json */ }
      rec('errors', 'the connection check asks both hosts through the app\'s own net layer', nc.s === 200 && !!(ncj.chesscom && ncj.chesscom.ok) && !!(ncj.lichess && ncj.lichess.ok), nc.s === 200 ? 'chess.com ' + (ncj.chesscom && ncj.chesscom.ok ? 'OK' : 'FAILED') + ', lichess ' + (ncj.lichess && ncj.lichess.ok ? 'OK' : 'FAILED') : 'status ' + nc.s);
      await app.nav('set'); await sleep(400);
      const hasBtn = await app.ev("!!document.querySelector('[data-set=\"netcheck:1\"]')");
      if (hasBtn) { await app.ev("document.querySelector('[data-set=\"netcheck:1\"]').click()"); }
      let uiTxt = ''; try { await app.until("(()=>{const e=document.querySelector('#netchktxt');return !!e && e.textContent.length>6 && !/جارٍ|Checking/.test(e.textContent)})()", 'the connection check result', 15000); uiTxt = String(await app.ev("(document.querySelector('#netchktxt')||{}).textContent||''")); } catch (e) { /* none */ }
      rec('errors', 'Settings -> About shows the result of the connection check', hasBtn === true && /chesscom/.test(uiTxt) && /lichess/.test(uiTxt), uiTxt.slice(0, 80) || 'no result line');
      // The log has to hold the failure, with the host and the code, or the box is all anyone has.
      let logged = '';
      try { logged = fs.readFileSync(path.join(app.profile, 'logs', 'chesslens.log'), 'utf8'); } catch (e) { /* no file */ }
      rec('errors', 'a failure is written to the log with its code, not as a network fault', /code=blocked/.test(logged) || /code=rate_limited/.test(logged), logged ? logged.trim().split('\n').slice(-1)[0].slice(0, 110) : 'no log file');
      await app.nav('home');
    } catch (e) { rec('errors', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }

    if (want('keys')) try {
      console.log('\n[keyboard — real key events, Latin and Arabic layouts]');
      await app.nav('lib'); await app.ev("document.querySelector('[data-open=g0]').click()"); await app.until("!document.querySelector('#v-game').hidden", 'game', 15000); await sleep(900);
      const cur = () => app.ev("[...document.querySelectorAll('.mc.cur')].map(e => e.textContent.trim()).join('|')");
      const first = () => app.ev("document.querySelector('#bd1 .sq').dataset.sq");
      const dialog = () => app.ev("!document.getElementById('dlgroot').hidden");
      const lib = () => app.ev("!document.getElementById('v-lib').hidden && document.activeElement && document.activeElement.id === 'lsrch'");
      await app.ev('document.activeElement && document.activeElement.blur()');
      const a0 = await cur(); await app.press('ArrowRight', 'ArrowRight', 39); await app.press('ArrowRight', 'ArrowRight', 39); const a1 = await cur();
      rec('keys', 'ArrowRight steps forward', a1 !== a0 && !!a1, `${a0 || '-'} → ${a1}`);
      await app.press('ArrowLeft', 'ArrowLeft', 37); const a2 = await cur(); rec('keys', 'ArrowLeft steps back', a2 !== a1, `${a1} → ${a2}`);
      await app.press('End', 'End', 35); const a3 = await cur(); await app.press('Home', 'Home', 36); const a4 = await cur(); rec('keys', 'End / Home jump to the last / first move', a3 !== a4, `${a4 || 'start'} … ${a3}`);
      for (const [label, f, o, ff] of [['Latin layout', 'f', 'o', 'f'], ['Arabic layout', 'ب', 'خ', 'ب']]) {
        const f0 = await first(); await app.press(f, 'KeyF', 70); const f1 = await first(); rec('keys', `${label}: F flips the board`, f0 !== f1, `${f0} → ${f1}`); if (f0 !== f1) await app.press(f, 'KeyF', 70);
        await app.press(o, 'KeyO', 79, 2); const dOpen = await dialog(); rec('keys', `${label}: Ctrl+O opens the PGN dialog`, dOpen === true); if (dOpen) { await app.press('Escape', 'Escape', 27); }
        await app.ev("document.querySelector('[data-open=g0]')&&0"); await app.nav('lib'); await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(700);
        await app.ev('document.activeElement && document.activeElement.blur()'); await app.press(ff, 'KeyF', 70, 2); rec('keys', `${label}: Ctrl+F jumps to the library search`, (await lib()) === true);
        await app.ev("document.activeElement && document.activeElement.blur()"); await app.nav('lib'); await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(700);
      }
      await app.nav('home'); await app.ev("document.querySelector('#iuser').focus()"); await app.press('Escape', 'Escape', 27);
      const still = await app.ev("document.activeElement && document.activeElement.id");
      rec('keys', 'Esc leaves a text field, so the shortcuts come back', still !== 'iuser', still === 'iuser' ? 'focus stays in #iuser' : '', 'warn');
    } catch (e) { rec('keys', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }

    if (want('motion')) try {
      console.log('\n[motion — what actually starts when you move around]');
      const watch = `window.__s=[]; if(!window.__w){window.__w=setInterval(()=>{document.getAnimations().forEach(a=>{const t=a.effect&&a.effect.target;window.__s.push((a.animationName||a.transitionProperty||'?')+'@'+(t&&(t.id||String(t.className).split(' ')[0])||'?'))})},16)}; 0`;
      const seen = () => app.ev("[...new Set(window.__s)].join(' ; ')");
      await app.ev(watch);
      const navs = []; for (const to of ['lib', 'stats', 'set', 'home']) { await app.ev('window.__s=[]'); await app.ev(`document.querySelector('[data-nav=${to}]').click()`); await sleep(650); navs.push((await seen()).split(' ; ').filter(x => x && !/navitem/.test(x))); }
      rec('motion', 'every screen change starts a screen animation', navs.every(x => x.length > 0), navs.map(x => x.length).join(','));
      await app.nav('lib'); await sleep(500); await app.ev('window.__s=[]');
      const box = await app.ev("(()=>{const b=document.querySelector('.lcbtn').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()");
      await app.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box[0], y: box[1] }); await sleep(420);
      rec('motion', 'a library card reacts when the pointer is on it', (await seen()).length > 0, (await seen()) || 'nothing moves');
      const blanket = await app.ev(`(()=>{const bad=[];for(const s of document.styleSheets){let rs;try{rs=s.cssRules}catch(e){continue}for(const r of rs){if(r.type===CSSRule.MEDIA_RULE&&/prefers-reduced-motion/.test(r.conditionText)){for(const x of r.cssRules){if(x.selectorText&&/^\\*/.test(x.selectorText.trim())&&/(animation|transition)(-duration)?:\\s*(none|1ms)/.test(x.cssText))bad.push(x.selectorText)}}}}return bad.length})()`);
      rec('motion', 'reduced-motion does not switch off every animation in the app', blanket === 0, blanket ? `${blanket} blanket "*{animation/transition: none}" rule(s)` : '');
      // 4.3.0 gave motion to the operating system and took the second switch out of Settings, so this
      // group asks what animates when the OS allows it: the emulation is put back to no-preference
      // here, and "reduce" is asked about on its own at the end of the group. Leaving "reduce" on
      // while asking "does anything animate" was the gate disagreeing with the release it checks.
      await app.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await app.nav('set');
      const hasCtl = await app.ev("!!document.querySelector('[data-set^=\"motion:\"]')");
      rec('motion', 'the OS owns motion: Settings has no Animations switch of its own', hasCtl === false, hasCtl ? 'a motion control is back in Settings' : '');
      // Press feedback: a button answers the press, not only the hover. Measured by holding the
      // pointer down on a real button and reading what the page says is animating.
      await app.nav('home'); await sleep(500);
      const bb = await app.ev("(()=>{const b=document.querySelector('#v-home .bt')||document.querySelector('.bt');if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
      if (bb) {
        await app.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bb[0], y: bb[1] });
        await app.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: bb[0], y: bb[1], button: 'left', clickCount: 1 });
        await sleep(120);
        const pressAnim = await app.ev("[...new Set(document.getAnimations().map(a=>a.transitionProperty||a.animationName||'?'))].join(' ; ')");
        await app.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bb[0], y: bb[1], button: 'left', clickCount: 1 });
        rec('motion', 'a button answers the press, not only the hover', /transform|scale/.test(String(pressAnim)), String(pressAnim).slice(0, 90) || 'nothing animates on press');
      }
      // A dialog arrives rather than blinking into place. Ctrl+O opens a real one, and the page is
      // asked what it is running.
      await app.nav('home'); await sleep(400);
      await app.ev('document.activeElement && document.activeElement.blur()');
      await app.press('o', 'KeyO', 79, 2);
      await sleep(140);
      const dlgAnim = await app.ev("(()=>{const d=document.querySelector('.dlgroot:not([hidden]) .dlg');if(!d)return '';return [...new Set(d.getAnimations().map(a=>a.animationName||a.transitionProperty||'?'))].join(' ; ')})()");
      await app.press('Escape', 'Escape', 27);
      rec('motion', 'a dialog arrives with a motion instead of blinking in', /cl-dlg-in|opacity/.test(String(dlgAnim)), String(dlgAnim).slice(0, 80) || 'no animation on the dialog');
      // Numbers count up: the accuracy figures on the game summary, measured by the counter the
      // count-up itself increments.
      await app.nav('lib'); await sleep(500);
      await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(1400);
      const cu = await app.ev('window.__cu||0');
      rec('motion', 'the accuracy figures count up instead of appearing', cu > 0, cu ? cu + ' count-up(s)' : 'no count-up ran');
      // The evaluation bar eases to its new height rather than jumping to it.
      await app.nav('lib'); await sleep(500);
      await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(1500);
      // The bar only carries an evaluation where the ply has one, so the value has to be there before a
      // move can change it. And the sample has to land inside the transition: press() waits 260ms after
      // the key, which is longer than the 220ms the bar takes, so an eased change is over by the time it
      // would be read - the same reason the board-slide check below dispatches raw key events. Four
      // plies, because two in a row can carry the same evaluation and then nothing changes to ease.
      try { await app.until("(()=>{const b=document.querySelector('#v-game .ebw');return !!b && !!b.style.transform})()", 'an evaluation on the bar', 15000); } catch (e) { /* the check below says so */ }
      let ebAnim = '';
      for (let i = 0; i < 4 && !/transform/.test(String(ebAnim)); i++) {
        if (i) await sleep(240);
        await app.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
        await app.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
        await sleep(70);
        ebAnim = await app.ev("(()=>{const b=document.querySelector('#v-game .ebw');if(!b)return '';return [...new Set(b.getAnimations().map(a=>a.transitionProperty||a.animationName||'?'))].join(' ; ')})()");
      }
      // The bar eases by scaling its own height (transform: scaleY), not by animating `height`, which
      // costs a layout on every frame. Either is an eased bar; the gate asks for the easing.
      rec('motion', 'the evaluation bar eases to its new height', /height|transform/.test(String(ebAnim)), String(ebAnim).slice(0, 70) || 'no transition on the eval bar');
      // A move badge pops in with an overshoot in Full, fades in Calm, and does neither in Off.
      await app.nav('lib'); await sleep(500);
      await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(500);
      const badgeAnim = await app.ev("(()=>{const b=document.querySelector('#v-game .vline .bdg');if(!b)return '';return [...new Set(b.getAnimations().map(a=>a.animationName||a.transitionProperty||'?'))].join(' ; ')})()");
      rec('motion', 'a move badge pops in instead of appearing', /cl-badge-in|cl-fade-in/.test(String(badgeAnim)), String(badgeAnim).slice(0, 70) || 'no animation on the badge');
      // A piece slides to its square and the last-move highlight fades in: both are Element.animate
      // or CSS animations on the board, so the page can be asked what it is running.
      await app.nav('lib'); await sleep(500);
      await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(1600);
      await app.ev('document.activeElement && document.activeElement.blur()');
      // The slide is 190ms and the fade 240ms, so the sample has to be taken inside them: press()
      // waits 260ms after the key, which is longer than both.
      await app.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
      await app.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
      await sleep(70);
      const boardAnim = await app.ev("[...new Set(document.getAnimations().map(a=>a.animationName||a.transitionProperty||'animate'))].join(' ; ')");
      rec('motion', 'the board animates a move: the piece slides and the last-move square fades', /cl-lm-fade|animate/.test(String(boardAnim)), String(boardAnim).slice(0, 80) || 'nothing animates on the board');
      // And the other half of the ruling: when the OS asks for reduced motion, the app goes calm.
      await app.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await app.ev('window.__s=[]'); await app.ev("document.querySelector('[data-nav=lib]').click()"); await sleep(650);
      // Calm is not the same as "no animation objects at all": the app shortens every duration to
      // almost nothing, which still leaves finished animations in getAnimations() for a frame. What
      // matters is that nothing runs long enough to be seen - with one deliberate exception: the two
      // loops that say work is happening (the engine spinner and the library's loading shimmer) are
      // slowed rather than stopped, because a loading signal that stops moving stops being one. They
      // have to come out slower than a second; everything else has to be gone.
      const calm = await app.ev(`(()=>{const LOOPS=/^(lskel|spin)$/;const nm=a=>a.animationName||a.transitionProperty||'?';
        const all=document.getAnimations().map(a=>{let d=0;try{const t=a.effect&&a.effect.getTiming();d=(t&&t.duration)||0}catch(e){d=0}return {n:nm(a),d}});
        const loops=all.filter(a=>LOOPS.test(a.n));
        const loud=all.filter(a=>!LOOPS.test(a.n)&&a.d>30).map(a=>a.n);
        const slowEnough=loops.every(a=>a.d>=1000);
        return {loud:loud.join(' ; '),loops:loops.map(a=>a.n+'@'+a.d).join(' ; '),slowEnough}})()`);
      const calmOk = calm && calm.loud === '' && calm.slowEnough;
      rec('motion', 'with the OS asking for reduced motion the app goes calm', calmOk, calmOk ? (calm.loops ? 'only the loops, slowed: ' + calm.loops : 'nothing runs long enough to see') : JSON.stringify(calm));
      await app.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    } catch (e) { rec('motion', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }

    if (want('layout')) try {
      console.log('\n[layout — overlaps, cut-off text, off-centre labels, no air under headings]');
      let total = 0, screens = 0; const byKind = {}; const sample = {};
      for (const lang of ['en', 'ar']) {
        // The language control is a segmented button carrying data-set="lang:ar", not data-lang. The
        // selector here was [data-lang=...], which matches nothing, so the "ar" pass of this loop was
        // a second English pass: every Arabic screen it claimed to check was English, and an RTL
        // defect could not have been found by it.
        await app.nav('set'); await sleep(400);
        const switched = await app.ev(`(()=>{const b=document.querySelector('[data-set="lang:${lang}"]');if(!b)return false;b.click();return true})()`);
        await sleep(600);
        if (!switched) rec('layout', 'the ' + lang + ' pass runs in ' + lang, false, 'no [data-set="lang:' + lang + '"] control on the settings screen');
        else if ((await app.ev('document.documentElement.lang')) !== lang) rec('layout', 'the ' + lang + ' pass runs in ' + lang, false, 'the control did not change the page language');
        for (const [w, h] of [[1180, 800], [860, 800], [420, 560]]) {
          await app.call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(420);
          for (const s of ['home', 'lib', 'stats', 'set', 'board', 'game']) {
            if (s === 'game') { await app.nav('lib'); await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(800); } else await app.nav(s);
            const still = await app.ev(SETTLE);
            const r = await app.ev(DETECT); total += r.total; screens++;
            if (still) console.log(`        (${still} endless animation(s) still running on ${lang} ${w}x${h} ${s})`);
            for (const i of r.issues) { byKind[i.k] = (byKind[i.k] || 0) + 1; (sample[i.k] = sample[i.k] || []).push(`${lang} ${w}x${h} ${s}: ${JSON.stringify(i)}`); }
            // A screenshot of a failing screen has to show what failed, and the defect is often below
            // the fold: the view is scrolled to its end before the picture is taken.
            if (SHOTS) { if (r.total) { await app.ev("(()=>{const v=[...document.querySelectorAll('[id^=v-]')].find(e=>!e.hidden&&e.offsetParent!==null);if(v)v.scrollTop=v.scrollHeight;return 1})()"); await sleep(200); } await app.shot(`layout-${lang}-${w}x${h}-${s}.png`); }
          }
        }
      }
      // The app ships one UI theme by design (design/PROMPT.md: dark only, no light palette), so the
      // theme dimension here is the board's four palettes: the same board in each, at two widths.
      for (const bt of ['green', 'brown', 'blue', 'slate']) {
        await app.nav('set');
        const hit = await app.ev(`(()=>{const b=document.querySelector('[data-set="board:${bt}"]');if(!b)return false;b.click();return true})()`);
        if (!hit) { rec('layout', 'the board palette ' + bt + ' can be chosen', false, 'no [data-set="board:' + bt + '"] control'); continue; }
        await sleep(300);
        for (const [w, h] of [[1180, 800], [420, 560]]) {
          await app.call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(300);
          await app.nav('lib'); await app.ev("document.querySelector('[data-open=g0]').click()"); await sleep(600);
          await app.ev(SETTLE);
          const r = await app.ev(DETECT); total += r.total; screens++;
          for (const i of r.issues) { byKind[i.k] = (byKind[i.k] || 0) + 1; (sample[i.k] = sample[i.k] || []).push(`board ${bt} ${w}x${h}: ${JSON.stringify(i)}`); }
        }
      }
      await app.call('Emulation.clearDeviceMetricsOverride');
      const soft = byKind['no-air-under-heading'] || 0, hard = total - soft; delete byKind['no-air-under-heading'];
      rec('layout', `no layout defects across ${screens} screens (limit ${MAX_LAYOUT})`, hard <= MAX_LAYOUT, `${hard} found: ${JSON.stringify(byKind)}`);
      rec('layout', 'headings have air under them (at least 4px)', soft === 0, soft ? `${soft} tight headings (a heading sits under 4px above the next line)` : '', 'warn');
      for (const [k, v] of Object.entries(sample)) console.log(`        e.g. ${k}: ${v[0].slice(0, 230)}`);
    } catch (e) { rec('layout', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }

    if (want('console')) try {
      console.log('\n[console]');
      const errs = app.events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => ((e.params.exceptionDetails.exception || {}).description || e.params.exceptionDetails.text || '').split('\n')[0]);
      rec('console', 'no uncaught exceptions in the page during the whole run', errs.length === 0, errs.slice(0, 3).join(' | '));
    } catch (e) { rec('console', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }
    // WP5: the wipe the server actually requires. Last, because a 200 wipes the seeded library.
    if (want('settings')) try {
      console.log('\n[settings - the wipe guard]');
      const WSEL = '[data-set="wipe:1"]';
      const bare = await app.api('/api/wipe', { method: 'POST', body: '{}' });
      rec('settings', 'a wipe without the word is refused', bare.s === 400, 'status ' + bare.s);
      await app.nav('set'); await sleep(400);
      const hasDlg = await app.ev(`!!document.querySelector('${WSEL}')`);
      if (hasDlg) { await app.ev(`document.querySelector('${WSEL}').click()`); await sleep(350); }
      const word = await app.ev("!!document.querySelector('#wipeword')");
      const blocked = await app.ev("(()=>{const b=document.querySelector('[data-ok]');return !b || b.disabled})()");
      const count = String(await app.ev("(()=>{const e=document.querySelector('.dlgroot:not([hidden]) .n');return e?e.textContent:''})()")).trim();
      rec('settings', 'the delete dialog asks for the word and starts with the button disabled', hasDlg === true && word === true && blocked === true, word ? 'dialog shows ' + count + ' game(s), button disabled until the word' : 'no dialog');
      await app.ev("(()=>{const w=document.querySelector('#wipeword');if(w){w.value='WIPE';w.dispatchEvent(new Event('input',{bubbles:true}))}})()");
      await sleep(150);
      const armed = await app.ev("(()=>{const b=document.querySelector('[data-ok]');return !!b && !b.disabled})()");
      rec('settings', 'typing the word arms the button', armed === true);
      const okWipe = await app.api('/api/wipe', { method: 'POST', body: JSON.stringify({ confirm: 'WIPE' }) });
      rec('settings', 'a wipe that carries the word is accepted', okWipe.s === 200, 'status ' + okWipe.s);
    } catch (e) { rec('settings', 'this group crashed before it finished', false, String(e.message).split('\n')[0].slice(0, 160)); }
  } finally { await app.close(); mock.srv.close(); }

  const failed = results.filter(r => r.ok === false);
  console.log(`\n${results.length} checks: ${results.filter(r => r.ok === true).length} passed, ${results.filter(r => r.ok === 'warn').length} warnings, ${failed.length} FAILED`);
  if (JSON_OUT) { fs.mkdirSync(path.dirname(path.resolve(JSON_OUT)), { recursive: true }); fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); }
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error('health-check crashed:', e.message); process.exit(2); });
