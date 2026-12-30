'use strict';
/* One request, in one order: the host is checked, then the page and its files are served, then the
 * API's two guards, then the routes in the order the page has always been answered in. A route
 * returns true when it answered; anything it throws becomes a status in errors.js. */
const fs = require('fs'),
  path = require('path');
const { serveAsset, MIME } = require('./static.js');
const { secHeaders } = require('./headers.js');
const { safeEq } = require('./auth.js');
const { json, mapError } = require('./errors.js');

const routes = [
  require('../routes/info.js'),
  require('../routes/analyze.js'),
  require('../routes/library.js'),
  require('../routes/settings.js'),
  require('../routes/import.js')
];

// The page's own scripts, served from the app folder rather than inlined into the page.
const PAGE_SCRIPTS = new Set([
  '/app.js',
  '/clui.js',
  '/vendor/chess.js',
  '/js/main.js',
  '/js/domain/judge.js',
  '/js/domain/openings.js',
  '/js/domain/stats.js',
  '/data/openings.json'
]);
const IMPORT_LOGIC = path.join(__dirname, '..', 'import', 'normalize.js');
// Named because the new checks in front of the page use them and a bare number in a status is the
// kind of thing nobody reads twice.
const SEE_OTHER = 302,
  UNAUTHORIZED = 401;

// The token, from the header the desktop app's session adds or from the cookie a browser gets when
// it presents ?t= once. A cookie is only trusted because it is HttpOnly, SameSite=Strict and scoped
// to this origin: no page from anywhere else can make the browser send it.
function tokenOf(req) {
  const h = req.headers['x-cl-token'];
  if (h) return h;
  const raw = req.headers.cookie || '';
  const m = /(?:^|;\s*)cl_t=([^;]+)/.exec(raw);
  if (!m) return '';
  // A cookie that is not valid percent-encoding made decodeURIComponent throw, and the throw left
  // through the router's catch-all: a request with no usable token was answered 500 instead of 401.
  // A cookie that cannot be decoded is a cookie that does not match.
  try {
    return decodeURIComponent(m[1]);
  } catch (_) {
    return '';
  }
}

function createRouter(ctx) {
  return async (req, res) => {
    try {
      const host = (req.headers.host || '').toLowerCase();
      const port = ctx.port();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
        secHeaders(res);
        res.writeHead(403);
        return res.end();
      } // DNS-rebinding guard
      const u = new URL(req.url, 'http://x');
      // F03 Option B: every request carries the token, the page included. Serving the page before
      // the check handed the token to anything that could reach the loopback port - a local process,
      // another user on a shared machine - and the "per-launch secret" then protected nothing.
      // The desktop app has the header added for it by its own session (src/main/security.js); a
      // browser opened by `npm run serve` exchanges a one-time ?t= for an HttpOnly cookie.
      if (!safeEq(tokenOf(req), ctx.token)) {
        // A bare browser visit to / gets one chance to present ?t= and is then sent back to the
        // clean URL, so the token never sits in an address bar, a history entry or a Referer.
        if ((u.pathname === '/' || u.pathname === '/index.html') && safeEq(u.searchParams.get('t') || '', ctx.token)) {
          secHeaders(res);
          res.writeHead(SEE_OTHER, { 'Set-Cookie': `cl_t=${ctx.token}; HttpOnly; SameSite=Strict; Path=/`, Location: '/' });
          return res.end();
        }
        secHeaders(res);
        return json(res, UNAUTHORIZED, { error: 'unauthorized' });
      }
      if (u.pathname === '/' || u.pathname === '/index.html') {
        secHeaders(res);
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Security-Policy': ctx.index.csp });
        return res.end(ctx.index.html);
      }
      // The page's modules live under /js and import each other by relative path, so the folder is
      // served as a folder: a new module must not need a server change to be loadable. Nothing
      // outside /js, and nothing that walks up out of it.
      // Read the file before writing the head. A missing module used to send 200 first and then
      // throw out of readFileSync, which left the response open for ever: the error path tried to
      // write a 500 on headers that were already sent and the catch swallowed it. A 404 is the
      // honest answer, and it arrives instead of a hang.
      const sendFile = (file, type) => {
        let body;
        try {
          body = fs.readFileSync(file);
        } catch (e) {
          secHeaders(res);
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Not found');
        }
        secHeaders(res);
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        return res.end(body);
      };
      if (u.pathname.startsWith('/js/') && u.pathname.endsWith('.js') && !u.pathname.includes('..'))
        return sendFile(path.join(ctx.root, u.pathname.slice(1)), MIME['.js']);
      if (PAGE_SCRIPTS.has(u.pathname)) return sendFile(path.join(ctx.root, u.pathname.slice(1)), MIME[path.extname(u.pathname)] || MIME['.js']);
      if (u.pathname === '/implib.js') return sendFile(IMPORT_LOGIC, MIME['.js']); // one copy of the import logic, shared by server and page
      if (serveAsset(ctx.root, u.pathname, res, secHeaders)) return;
      if (!u.pathname.startsWith('/api/')) {
        secHeaders(res);
        res.writeHead(404);
        return res.end('Not found');
      }
      const sfs = req.headers['sec-fetch-site'];
      if ((sfs && sfs !== 'same-origin' && sfs !== 'none') || (req.headers.origin && req.headers.origin !== `http://${host}`))
        return json(res, 403, { error: 'forbidden' });
      for (const route of routes) {
        if (await route(ctx, req, res, u)) return;
      }
      return json(res, 404, { error: 'not found' });
    } catch (e) {
      mapError(res, e);
    }
  };
}

module.exports = { createRouter };
