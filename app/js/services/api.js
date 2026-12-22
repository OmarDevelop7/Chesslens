// The one place the page talks to its own server. Every call is JSON, and a failure keeps the
// server's own error code and message instead of turning into a bare "api 503".
//
// The page does not hold the token any more (F03). In the desktop app the main process adds the
// header to every request this session makes; in a browser opened by `npm run serve` the cookie the
// server set when it was given ?t= travels on its own. Nothing here can leak what it never sees.

export async function api(p, o = {}) {
  return (await apiRaw(p, o)).json();
}

// The same call without reading the body as JSON: the backup is as big as the whole library and is
// read as a stream, so the one response that would not fit in a single JSON.parse gets its own way in.
export async function apiRaw(p, o = {}) {
  const r = await fetch(p, { ...o, credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(o.headers || {}) } });
  if (!r.ok) {
    // keep the server's own explanation: a bare "api 503" tells the user nothing
    let c = '',
      m = '',
      d = '';
    try {
      const j = await r.json();
      c = j.error || '';
      m = j.message || '';
      // R3: the server already says why - "upstream 403", "Redirect was cancelled" - and the page
      // used to throw that away and show a sentence keyed by the code alone, so a failing import
      // could not be diagnosed by the person it happened to.
      d = j.detail || '';
    } catch (_) {
      /* the body was not JSON; the status still says what happened */
    }
    const e = /** @type {Error & {code?: string, status?: number, detail?: string}} */ (new Error(m || 'api ' + r.status));
    e.code = c;
    e.status = r.status;
    e.detail = d;
    throw e;
  }
  return r;
}
