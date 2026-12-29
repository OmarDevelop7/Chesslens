'use strict';
/* The only network this app does: chess.com and lichess, through an allow-list, with the retry
 * ladder the import code relies on. */
const IMP = require('../import/normalize.js');
const UP = { chesscom: process.env.CL_UP_CHESSCOM || 'https://api.chess.com', lichess: process.env.CL_UP_LICHESS || 'https://lichess.org' };
// F09: identify the client honestly. The old string spoofed a browser and named a version that
// had not been the app's for two years; the providers' own documentation asks API clients to say
// who they are, and an operator who wants to throttle or contact us can only do that if we do.
const UA_FOR = version => 'ChessLens/' + (version || '0.0.0') + ' (+https://github.com/OmarDevelop7/Chesslens)';
const UA = UA_FOR('');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hostOf = u => new URL(u).host;
// Read a response body with a ceiling, and stop reading the moment the ceiling is passed. The old
// code downloaded everything and then measured it, so a 200 MB answer was already in memory before
// it was called too large.
async function readCapped(r, cap) {
  if (!r.body || typeof r.body.getReader !== 'function') {
    const t = await r.text(); // a test double, or a runtime without a body stream
    if (t.length > cap) throw Object.assign(new Error('too large'), { code: 'too_large' });
    return Buffer.from(t);
  }
  const reader = r.body.getReader(),
    chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > cap) {
      try {
        await reader.cancel();
      } catch (e) {
        /* the stream is already gone */
      }
      throw Object.assign(new Error('too large'), { code: 'too_large' });
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}
const MAX_TEXT = 12000000,
  MAX_IMAGE = 90000,
  MAX_HOPS = 3;

function makeNet(fetchImpl, version) {
  const UA_NOW = UA_FOR(version);
  const avOk = u => IMP.AV_RE.test(u) || (process.env.CL_TEST === '1' && u.startsWith(UP.chesscom));
  const allowed = new Set([hostOf(UP.chesscom), hostOf(UP.lichess)]);
  // A redirect may move within the same site (api.chess.com -> chess.com, a www hop), which is
  // normal, but not to anywhere else. Anything outside this set is refused.
  const redirectOk = new Set([...allowed, 'chess.com', 'www.chess.com', 'lichess.org', 'www.lichess.org']);
  /* The retry ladder and the hop loop are one algorithm and splitting them would hide that. */
  /* eslint-disable complexity, max-depth */
  // The request options for one attempt: a GET unless a body was given, with the same headers either
  // way. Kept out of raw() so the retry ladder stays readable.
  const reqOpts = (signal, accept, o) => ({
    signal,
    method: o.method || 'GET',
    body: o.body,
    headers: { 'User-Agent': UA_NOW, Accept: accept || 'application/json', ...(o.body ? { 'Content-Type': o.type || 'application/x-www-form-urlencoded' } : {}) },
    redirect: 'manual',
    // The ceiling travels with the request: the process that reads the socket stops at it, instead
    // of handing over everything and letting this process measure it afterwards.
    cap: o.cap,
  });
  async function raw(url, accept, opts) {
    const o = opts || {};
    if (!allowed.has(hostOf(url))) throw Object.assign(new Error('blocked host'), { code: 'blocked_host' });
    let last;
    // A 429 means "slow down", not "try again immediately": the old ladder (0.5s, 1s, 1.5s)
    // hammered the host that had just asked for a pause, which is how an import turned into a
    // rate-limit failure. Honour Retry-After when it is offered, and back off further each time.
    const BACKOFF = [800, 2500, 6000];
    for (let a = 0; a < 3; a++) {
      const ac = new AbortController(),
        to = setTimeout(() => ac.abort(), 20000);
      try {
        // Redirects are followed here, one hop at a time, because redirect: 'follow' makes the
        // request to the next host before any of our code can look at where it points. A hop to a
        // host that is not on the list is now refused before that request exists.
        let at = url;
        /** @type {any} */
        let r;
        for (let hop = 0; ; hop++) {
          r = await fetchImpl(at, reqOpts(ac.signal, accept, o));
          const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
          if (!loc) break;
          if (hop >= MAX_HOPS) throw Object.assign(new Error('too many redirects'), { code: 'upstream' });
          let next;
          try {
            next = new URL(loc, at).toString();
          } catch (e) {
            throw Object.assign(new Error('bad redirect'), { code: 'upstream' });
          }
          if (!redirectOk.has(hostOf(next))) throw Object.assign(new Error('blocked host'), { code: 'blocked_host' });
          at = next;
        }
        // The final URL is checked as well: a test double or a runtime that followed on its own
        // must not be able to land somewhere the list does not name.
        /** @type {string|null} */
        let finalHost = null;
        try {
          finalHost = hostOf(r.url || at);
        } catch (e) {
          finalHost = null;
        }
        if (!finalHost || !redirectOk.has(finalHost)) throw Object.assign(new Error('blocked host'), { code: 'blocked_host' });
        if (r.ok) return r;
        const e = new Error('upstream ' + r.status);
        e.status = r.status;
        if (r.status === 404) {
          e.code = 'not_found';
          throw e;
        }
        if (r.status === 403) e.code = 'blocked';
        else if (r.status === 429) e.code = 'rate_limited';
        else e.code = 'upstream';
        last = e;
        if (r.status < 500 && r.status !== 429) throw e;
        if (r.status === 429) {
          const ra = Number(r.headers.get('retry-after'));
          if (ra > 0) e.retryAfter = Math.min(30, ra) * 1000;
        }
      } catch (e) {
        if (e.code === 'not_found' || e.code === 'blocked' || e.code === 'blocked_host') throw e;
        if (!e.code)
          e.code = e.name === 'AbortError' ? 'timeout' : /ENOTFOUND|ECONNREFUSED|fetch failed|ERR_|network/i.test(String(e.message)) ? 'network' : 'upstream';
        last = e;
      } finally {
        clearTimeout(to);
      }
      await sleep(last && last.retryAfter ? last.retryAfter : BACKOFF[a]);
    }
    throw last;
  }
  /* eslint-enable complexity, max-depth */
  const getText = async (url, accept) => (await readCapped(await raw(url, accept, { cap: MAX_TEXT }), MAX_TEXT)).toString('utf8');
  const getJSON = async url => JSON.parse(await getText(url));
  // One POST, for the lichess user batch: the same host list, the same retry ladder and the same
  // redirect rules as a GET, so nothing here can reach a host the GET path could not.
  const postText = async (url, body, type) =>
    (await readCapped(await raw(url, 'application/json', { method: 'POST', body, type, cap: MAX_TEXT }), MAX_TEXT)).toString('utf8');
  const postJSON = async (url, body, type) => JSON.parse(await postText(url, body, type));
  /* An avatar is a picture of a player, and the same rule that governs every other request governs
     this one: each hop is checked before it is followed. This used redirect:'follow', which checked
     the URL it started from and nothing after it, so an avatar URL that answered with a Location to
     another host had us read that host. The hop loop is the one raw() uses, in miniature. */
  /* An avatar is a picture of a player, and the same rule that governs every other request governs
     this one: each hop is checked before it is followed. This used redirect:'follow', which checked
     the URL it started from and nothing after it, so an avatar URL that answered with a Location to
     another host had us read that host. The hop loop is the one raw() uses, in miniature, and it is
     its own function so this one stays a short statement of what an avatar is. */
  const avatarAt = (at, hopOk, signal) => fetchImpl(at, { signal, headers: { 'User-Agent': UA_NOW, Accept: 'image/*' }, redirect: 'manual', cap: MAX_IMAGE }).then(r => {
    const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (!loc) return hopOk(r.url || at) ? r : null;
    let next;
    try {
      next = new URL(loc, at).toString();
    } catch (e) {
      return null;
    }
    return hopOk(next) ? avatarAt(next, hopOk, signal) : null;
  });
  async function dataUri(url) {
    try {
      if (!avOk(url)) return '';
      // An avatar lives on the site's picture host, which is not the API host the request list
      // names, so a hop is checked against the avatar rule as well as the request list.
      const hopOk = u => {
        try {
          return avOk(u) || redirectOk.has(hostOf(u));
        } catch (e) {
          return false;
        }
      };
      const ac = new AbortController(),
        to = setTimeout(() => ac.abort(), 8000);
      try {
        const r = await avatarAt(url, hopOk, ac.signal);
        if (!r) return '';
        const ct = (r.headers.get('content-type') || '').split(';')[0];
        if (!r.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(ct)) return '';
        const buf = await readCapped(r, MAX_IMAGE); // stops reading at the ceiling, not after it
        return `data:${ct};base64,${buf.toString('base64')}`;
      } finally {
        clearTimeout(to);
      }
    } catch (e) {
      return '';
    }
  }
  return IMP.mk({ UP, getText, getJSON, postJSON, dataUri, avOk: avOk });
}
const USER_RE = IMP.USER_RE;
const HTTP_FOR = { not_found: 404, blocked: 502, rate_limited: 429, timeout: 504, network: 502, upstream: 502 };

module.exports = { makeNet, HTTP_FOR, USER_RE, UP, UA, UA_FOR, readCapped, MAX_TEXT, MAX_IMAGE };
