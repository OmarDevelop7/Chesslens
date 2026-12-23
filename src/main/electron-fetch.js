'use strict';
/* A fetch() for the server process, built on Electron's net.request, that behaves like the standard one where
 * net/upstream.js relies on it: it can hand back a 3xx with its Location (redirect:'manual') and it streams
 * the body.
 *
 * Why not net.fetch: with redirect:'manual' Electron does not return the 3xx, it rejects with "Redirect was
 * cancelled", so any host that answered with a single redirect made every import fail. net.request reports
 * each redirect as an event instead, which is what the hop-by-hop allow-list needs. */

/* global ReadableStream */
const abortError = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });

// eslint-disable-next-line max-params -- the five things a response is built from
function makeResponse(status, rawHeaders, res, url, req) {
  const hdr = {};
  for (const [k, v] of Object.entries(rawHeaders || {})) hdr[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  const body = res ? new ReadableStream({
    start(c) {
      // desiredSize is null once the stream is gone; the comparison used to coerce that to 0 and pause,
      // so the explicit test keeps the behaviour the reader already had (and typechecks).
      res.on('data', ch => { c.enqueue(new Uint8Array(ch)); const want = c.desiredSize; if (want === null || want <= 0) res.pause(); });
      res.on('end', () => { try { c.close(); } catch (_) { /* already closed */ } });
      res.on('error', e => { try { c.error(e); } catch (_) { /* already closed */ } });
      res.on('aborted', () => { try { c.error(abortError()); } catch (_) { /* already closed */ } });
    },
    pull() { res.resume(); },
    cancel() { try { req.abort(); } catch (_) { /* already finished */ } }
  }) : null;
  const drain = async () => {
    if (!body) return new Uint8Array(0);
    const parts = []; const rd = body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(Buffer.from(value)); }
    return Buffer.concat(parts);
  };
  return {
    status, ok: status >= 200 && status < 300, url,
    headers: { get: k => (hdr[String(k).toLowerCase()] ?? null) },
    // The whole header set, for the caller that has to hand this response across a process
    // boundary (src/main/remote-fetch.js): a Response object cannot cross it, its fields can.
    rawHeaders: hdr,
    body,
    async arrayBuffer() { const b = await drain(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
    async text() { return (await drain()).toString('utf8'); }
  };
}

// Chromium reports a request that never reached the network as net::ERR_FAILED. On Windows that is
// what a request made while the network service is still coming up looks like, and it is not a
// statement about the host. One retry, once, turns that into a working import instead of an error
// box - and the second failure is still reported honestly.
const RETRY_MS = 400;
const isNetFailure = e => /^net::ERR_FAILED\b/.test(String((e && e.message) || e));

function makeElectronFetch(net) {
  const once = (url, init) => new Promise((resolve, reject) => {
      const { signal, headers = {}, redirect = 'follow', method = 'GET' } = init;
      if (signal && signal.aborted) return reject(abortError());
      let settled = false; let req;
      const finish = (fn, v) => { if (settled) return; settled = true; if (signal) signal.removeEventListener('abort', onAbort); fn(v); };
      const onAbort = () => { try { req.abort(); } catch (_) { /* gone */ } finish(reject, abortError()); };
      try { req = net.request({ url, method, redirect: 'manual' }); } catch (e) { return reject(e); }
      for (const [k, v] of Object.entries(headers)) req.setHeader(k, v);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      req.on('redirect', (status, _method, location, rawHeaders) => {
        if (redirect === 'follow') { try { req.followRedirect(); } catch (e) { finish(reject, e); } return; }
        if (redirect === 'error') { try { req.abort(); } catch (_) { /* gone */ } finish(reject, new Error('Attempted to redirect, but redirect policy was "error"')); return; }
        try { req.abort(); } catch (_) { /* gone */ }
        finish(resolve, makeResponse(status, { ...rawHeaders, location }, null, url, req));
      });
      req.on('response', res => finish(resolve, makeResponse(res.statusCode, res.headers, res, url, req)));
      req.on('error', e => finish(reject, e));
      req.end();
    });
  return function electronFetch(url, init = {}) {
    return once(url, init).catch(e => {
      if (!isNetFailure(e) || (init.signal && init.signal.aborted)) throw e;
      return new Promise(r => setTimeout(r, RETRY_MS)).then(() => once(url, init));
    });
  };
}

module.exports = { makeElectronFetch };
