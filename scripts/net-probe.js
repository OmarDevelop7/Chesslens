'use strict';
/* eslint-disable no-undef, complexity, max-lines-per-function, max-depth, max-params, no-unused-vars */
/* The owner's diagnostic, run with `npx electron scripts/net-probe.js`: it names the page's and
 * Electron's globals on purpose and its table code is long. It ships as the kit supplied it. */
/* net-probe.js — find out WHY imports fail, on the machine where they fail. One file, no repo changes.
 *
 *   cd <your ChessLens folder>          (any folder where `electron` is installed works)
 *   npx electron net-probe.js
 *
 * It asks chess.com and lichess the same questions every way the app could ask them — Electron's net.fetch from
 * the main process and from a utility process, plain Node fetch, and net.request — with three different
 * User-Agent strings and with redirects followed or handled by hand. Then it prints a table and a verdict, and
 * saves the same text to net-probe-report.txt. Paste that file back into the chat/agent: it settles the cause.
 *
 * Override targets (for a local test): PROBE_CHESSCOM, PROBE_LICHESS, PROBE_REDIRECT.
 */
const electron = require('electron');
const fs = require('fs');
const { net } = electron;

const CC = process.env.PROBE_CHESSCOM || 'https://api.chess.com';
const LI = process.env.PROBE_LICHESS || 'https://lichess.org';
const TARGETS = [
  ['chess.com profile', CC + '/pub/player/hikaru'],
  ['chess.com archives', CC + '/pub/player/hikaru/games/archives'],
  ['lichess profile', LI + '/api/user/DrNykterstein'],
  ['lichess games', LI + '/api/games/user/DrNykterstein?max=1&pgnInJson=true'],
  ['redirect (http→https)', process.env.PROBE_REDIRECT || 'http://lichess.org/api/user/DrNykterstein']
];
const UAS = [
  ['electron-default', null],
  ['old browser-like', 'Mozilla/5.0 (compatible; ChessLens/2.0; +https://github.com)'],
  ['new ChessLens/x.y.z', 'ChessLens/4.2.0 (+https://github.com/OmarDevelop7/Chesslens)']
];
const TIMEOUT_MS = 12000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const short = e => String((e && (e.code || e.message)) || e).split('\n')[0].slice(0, 70);

async function viaFetch(fetchImpl, url, ua, redirect) {
  const t0 = Date.now(); const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, { redirect, signal: ctl.signal, headers: { Accept: 'application/json', ...(ua ? { 'User-Agent': ua } : {}) } });
    const loc = r.headers.get('location');
    await r.arrayBuffer().catch(() => {});
    return { status: r.status, ms: Date.now() - t0, note: loc ? 'Location readable' : r.status >= 300 && r.status < 400 ? 'redirect, no Location' : '' };
  } catch (e) { return { status: 'ERR', ms: Date.now() - t0, note: short(e) }; } finally { clearTimeout(timer); }
}

// The approach a fix would use: net.request lets the code SEE each redirect and decide, instead of failing.
function viaRequest(url, ua) {
  return new Promise(resolve => {
    const t0 = Date.now(); let hops = 0; let done = false;
    const fin = x => { if (!done) { done = true; clearTimeout(timer); resolve({ ms: Date.now() - t0, ...x }); } };
    let req;
    try { req = net.request({ url, redirect: 'manual', method: 'GET' }); } catch (e) { return resolve({ status: 'ERR', ms: 0, note: short(e) }); }
    if (ua) req.setHeader('User-Agent', ua);
    req.setHeader('Accept', 'application/json');
    const timer = setTimeout(() => { try { req.abort(); } catch (e) { /* gone */ } fin({ status: 'ERR', note: 'timeout' }); }, TIMEOUT_MS);
    req.on('redirect', (status, method, redirectUrl) => { hops++; try { req.followRedirect(); } catch (e) { fin({ status: 'ERR', note: short(e) }); } });
    req.on('response', res => { res.on('data', () => {}); res.on('end', () => fin({ status: res.statusCode, note: hops ? `followed ${hops} redirect(s) by hand` : '' })); res.on('error', e => fin({ status: 'ERR', note: short(e) })); });
    req.on('error', e => fin({ status: 'ERR', note: short(e) }));
    req.end();
  });
}

async function probeAll(proc) {
  const rows = [];
  const add = (client, ua, redirect, target, r) => rows.push({ proc, client, ua, redirect, target, status: r.status, ms: r.ms, note: r.note || '' });
  for (const [tName, url] of TARGETS) {
    for (const [uName, ua] of UAS) {
      for (const redirect of ['follow', 'manual']) { add('net.fetch', uName, redirect, tName, await viaFetch((u, o) => net.fetch(u, o), url, ua, redirect)); await sleep(120); }
      if (proc === 'main') { add('node fetch', uName, 'follow', tName, await viaFetch((u, o) => globalThis.fetch(u, o), url, ua, 'follow')); await sleep(120); }
      add('net.request', uName, 'by hand', tName, await viaRequest(url, ua)); await sleep(120);
    }
  }
  return rows;
}

function table(rows) {
  const cols = ['proc', 'client', 'ua', 'redirect', 'target', 'status', 'ms', 'note'];
  const w = Object.fromEntries(cols.map(c => [c, Math.max(c.length, ...rows.map(r => String(r[c]).length))]));
  const line = r => cols.map(c => String(r[c]).padEnd(w[c])).join('  ');
  return [line(Object.fromEntries(cols.map(c => [c, c]))), ...rows.map(line)].join('\n');
}

function verdict(rows) {
  const out = []; const ok = r => typeof r.status === 'number' && r.status >= 200 && r.status < 400;
  const pick = f => rows.filter(f);
  const redirT = pick(r => r.target.startsWith('redirect'));
  const manualFail = redirT.filter(r => r.client === 'net.fetch' && r.redirect === 'manual' && !ok(r));
  const followOk = redirT.filter(r => r.client === 'net.fetch' && r.redirect === 'follow' && ok(r));
  if (manualFail.length && followOk.length) out.push(`CONFIRMED: net.fetch with redirect:'manual' fails on a redirect (${manualFail[0].note}) while redirect:'follow' works. The app must not use redirect:'manual' with net.fetch.`);
  const byUa = u => pick(r => r.client === 'net.fetch' && r.redirect === 'follow' && r.ua === u && !r.target.startsWith('redirect'));
  const rate = a => a.length ? a.filter(ok).length / a.length : 0;
  const rNew = rate(byUa('new ChessLens/x.y.z')), rOld = rate(byUa('old browser-like')), rDef = rate(byUa('electron-default'));
  if (rNew < Math.max(rOld, rDef) - 0.2) out.push(`LIKELY: the new User-Agent is being refused (works ${Math.round(rNew * 100)}% vs ${Math.round(Math.max(rOld, rDef) * 100)}% for the others). Statuses: ${[...new Set(byUa('new ChessLens/x.y.z').filter(r => !ok(r)).map(r => r.status))].join(', ')}.`);
  const m = pick(r => r.proc === 'main' && r.client === 'net.fetch' && r.redirect === 'follow' && !r.target.startsWith('redirect'));
  const u = pick(r => r.proc === 'utility' && r.client === 'net.fetch' && r.redirect === 'follow' && !r.target.startsWith('redirect'));
  if (u.length && rate(u) < rate(m) - 0.2) out.push(`LIKELY: net.fetch works in the main process (${Math.round(rate(m) * 100)}%) but not in the utility process (${Math.round(rate(u) * 100)}%). Errors: ${[...new Set(u.filter(r => !ok(r)).map(r => r.note || r.status))].slice(0, 3).join(' | ')}.`);
  const nf = pick(r => r.client === 'node fetch' && !r.target.startsWith('redirect')); const nef = pick(r => r.proc === 'main' && r.client === 'net.fetch' && r.redirect === 'follow' && !r.target.startsWith('redirect'));
  if (nf.length && rate(nf) < rate(nef) - 0.2) out.push(`NOTE: plain Node fetch is refused (${Math.round(rate(nf) * 100)}%) where net.fetch is not (${Math.round(rate(nef) * 100)}%). Keep using net.fetch / net.request.`);
  const errs = rows.filter(r => r.status === 'ERR'); const codes = [...new Set(errs.map(r => r.note))].filter(x => /ERR_|ENOTFOUND|ECONN|CERT|PROXY|TIMEOUT|timeout/i.test(x));
  if (rows.every(r => !ok(r))) out.push(`EVERYTHING FAILED: this is the machine's network, not the app (proxy, firewall, antivirus HTTPS scanning, DNS, or no internet). Error codes seen: ${codes.join(', ') || [...new Set(errs.map(r => r.note))].slice(0, 4).join(', ')}.`);
  const req = pick(r => r.client === 'net.request' && ok(r)); if (redirT.some(r => r.client === 'net.request' && ok(r))) out.push('GOOD: net.request can follow the redirect by hand, so a fix can still check every hop against the allow-list.');
  if (!out.length) out.push('No obvious cause in these requests. If the app still fails, send this whole report plus the app log.');
  return out;
}

async function main() {
  const { app, utilityProcess } = electron;
  await app.whenReady();
  console.log(`Electron ${process.versions.electron} / Chromium ${process.versions.chrome} / Node ${process.versions.node} on ${process.platform} ${process.arch}`);
  console.log(`Targets: ${CC}  ${LI}\nThis takes about a minute…`);
  const rows = await probeAll('main');
  const child = utilityProcess.fork(__filename, ['--child'], { stdio: 'inherit' });
  const uRows = await new Promise(resolve => { const t = setTimeout(() => resolve([{ proc: 'utility', client: 'net.fetch', ua: '-', redirect: '-', target: '-', status: 'ERR', ms: 0, note: 'utility process did not answer in 180s' }]), 180000); child.on('message', m => { clearTimeout(t); resolve(m.rows); }); child.on('exit', code => { clearTimeout(t); resolve([{ proc: 'utility', client: 'net.fetch', ua: '-', redirect: '-', target: '-', status: 'ERR', ms: 0, note: 'utility process exited (' + code + ')' }]); }); });
  const all = rows.concat(uRows);
  const text = [`ChessLens net-probe — ${new Date().toISOString()}`, `Electron ${process.versions.electron} / Chromium ${process.versions.chrome} / Node ${process.versions.node} on ${process.platform} ${process.arch}`, '', table(all), '', 'VERDICT', ...verdict(all).map(x => ' • ' + x), ''].join('\n');
  console.log('\n' + text);
  try { fs.writeFileSync('net-probe-report.txt', text); console.log('Saved: net-probe-report.txt'); } catch (e) { /* read-only folder */ }
  app.quit();
}

if (process.parentPort) {
  // utility-process side: the same questions, from the same kind of process the packaged app uses for its server
  probeAll('utility').then(rows => process.parentPort.postMessage({ rows }));
} else {
  main().catch(e => { console.error('net-probe failed:', e); process.exit(1); });
}
