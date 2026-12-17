'use strict';
/* The only network this app does: chess.com and lichess, through an allow-list, with the retry
 * ladder the import code relies on. */
const IMP = require('../import/normalize.js');
const UP = { chesscom: process.env.CL_UP_CHESSCOM || 'https://api.chess.com', lichess: process.env.CL_UP_LICHESS || 'https://lichess.org' };
const UA = 'Mozilla/5.0 (compatible; ChessLens/2.0; +https://github.com)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hostOf = u => new URL(u).host;
function makeNet(fetchImpl) {
  const avOk = u => IMP.AV_RE.test(u) || (process.env.CL_TEST === '1' && u.startsWith(UP.chesscom));
  const allowed = new Set([hostOf(UP.chesscom), hostOf(UP.lichess)]);
  // A redirect may move within the same site (api.chess.com -> chess.com, a www hop), which is
  // normal, but not to anywhere else. Anything outside this set is refused.
  const redirectOk = new Set([...allowed, 'chess.com', 'www.chess.com', 'lichess.org', 'www.lichess.org']);
  async function raw(url, accept) {
    if (!allowed.has(hostOf(url))) throw Object.assign(new Error('blocked host'), { code: 'blocked_host' });
    let last;
    // A 429 means "slow down", not "try again immediately": the old ladder (0.5s, 1s, 1.5s)
    // hammered the host that had just asked for a pause, which is how an import turned into a
    // rate-limit failure. Honour Retry-After when it is offered, and back off further each time.
    const BACKOFF = [800, 2500, 6000];
    for (let a = 0; a < 3; a++) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000);
      try {
        const r = await fetchImpl(url, { signal: ac.signal, headers: { 'User-Agent': UA, Accept: accept || 'application/json' }, redirect: 'follow' });
        // A redirect can land anywhere, and the allow-list only checked the URL we asked for:
        // an upstream answering with a Location to another host would have had us read it.
        // The final URL is checked too, before a byte of the body is trusted.
        let finalHost = null;
        try { finalHost = hostOf(r.url || url); } catch (e) { finalHost = null; }
        if (!finalHost || !redirectOk.has(finalHost)) throw Object.assign(new Error('blocked host'), { code: 'blocked_host' });
        if (r.ok) return r;
        const e = new Error('upstream ' + r.status); e.status = r.status;
        if (r.status === 404) { e.code = 'not_found'; throw e; }
        if (r.status === 403) e.code = 'blocked'; else if (r.status === 429) e.code = 'rate_limited'; else e.code = 'upstream';
        last = e; if (r.status < 500 && r.status !== 429) throw e;
        if (r.status === 429) { const ra = Number(r.headers.get('retry-after')); if (ra > 0) e.retryAfter = Math.min(30, ra) * 1000; }
      } catch (e) {
        if (e.code === 'not_found' || e.code === 'blocked' || e.code === 'blocked_host') throw e;
        if (!e.code) e.code = e.name === 'AbortError' ? 'timeout' : /ENOTFOUND|ECONNREFUSED|fetch failed|ERR_|network/i.test(String(e.message)) ? 'network' : 'upstream';
        last = e;
      } finally { clearTimeout(to); }
      await sleep(last && last.retryAfter ? last.retryAfter : BACKOFF[a]);
    }
    throw last;
  }
  const getText = async (url, accept) => { const t = await (await raw(url, accept)).text(); if (t.length > 12e6) throw new Error('too large'); return t; };
  const getJSON = async url => JSON.parse(await getText(url));
  async function dataUri(url) {
    try {
      if (!avOk(url)) return '';
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
      try {
        const r = await fetchImpl(url, { signal: ac.signal, headers: { 'User-Agent': UA, Accept: 'image/*' }, redirect: 'follow' });
        const ct = (r.headers.get('content-type') || '').split(';')[0];
        if (!r.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(ct)) return '';
        const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 90000) return '';
        return `data:${ct};base64,${buf.toString('base64')}`;
      } finally { clearTimeout(to); }
    } catch (e) { return ''; }
  }
  return IMP.mk({ UP, getText, getJSON, dataUri, avOk: avOk });
}
const USER_RE = IMP.USER_RE;
const HTTP_FOR = { not_found: 404, blocked: 502, rate_limited: 429, timeout: 504, network: 502, upstream: 502 };

module.exports = { makeNet, HTTP_FOR, USER_RE, UP, UA };
