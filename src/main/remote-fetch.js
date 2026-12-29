'use strict';
/* A fetch() that runs in the main process, for the server process to use.
 *
 * Why it is not called directly from the server: the server lives in a utility process, and on
 * Windows the utility process does not share the main process's network context (Electron's own
 * tracker, #44264: the certificate and proxy configuration is not the same there). A machine with
 * a TLS-inspecting antivirus or a proxy therefore answered every request from the utility process
 * with net::ERR_FAILED while the main process reached the same hosts - which is exactly the
 * 4.2.1 import failure. The request is made here instead, over the message channel the two
 * processes already share for the library key.
 *
 * The shape the caller sees is the same one src/main/electron-fetch.js returns, so
 * src/server/net/upstream.js does not know which process answered. */

/* global ReadableStream */
/* The answer main sent, as the same fetch-shaped object src/main/electron-fetch.js returns: the
 * caller must not be able to tell which process made the request. */
function responseOf(r, url) {
  const h = (r && r.headers) || {};
  const body = Buffer.from((r && r.body) || '', 'base64');
  return {
    status: r.status,
    ok: r.status >= 200 && r.status < 300,
    url,
    headers: { get: k => (h[String(k).toLowerCase()] ?? null) },
    body: new ReadableStream({
      start(c) {
        if (body.length) c.enqueue(new Uint8Array(body));
        c.close();
      }
    }),
    async arrayBuffer() {
      return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
    },
    async text() {
      return body.toString('utf8');
    }
  };
}

function makeRemoteFetch(ask, post) {
  let nextId = 1;
  return function remoteFetch(url, init = {}) {
    const { signal, headers = {}, redirect = 'follow', method = 'GET', cap } = init;
    if (signal && signal.aborted) return Promise.reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
    const id = 'f' + nextId++;
    const hdr = { ...headers };
    const timeoutMs = Number(init.timeoutMs) > 0 ? Number(init.timeoutMs) : 20000;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, v) => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        fn(v);
      };
      // The signal cannot cross the process boundary, so an abort is answered here: the request
      // in main is told to stop, and the caller gets the same AbortError a local fetch would give.
      const onAbort = () => {
        try {
          post('fetch-abort', id);
        } catch (_) {
          /* the channel is gone; the request dies with it */
        }
        finish(reject, Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      ask('fetch', { id, url, method, headers: hdr, redirect, timeoutMs, cap }).then(r => finish(resolve, responseOf(r, url)), e => finish(reject, e));
    });
  };
}

module.exports = { makeRemoteFetch };
