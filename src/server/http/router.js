'use strict';
/* One request, in one order: the host is checked, then the page and its files are served, then the
 * API's two guards, then the routes in the order the page has always been answered in. A route
 * returns true when it answered; anything it throws becomes a status in errors.js. */
const fs = require('fs'), path = require('path');
const { serveAsset, MIME } = require('./static.js');
const { secHeaders } = require('./headers.js');
const { safeEq } = require('./auth.js');
const { json, mapError } = require('./errors.js');

const routes = [
  require('../routes/info.js'),
  require('../routes/analyze.js'),
  require('../routes/library.js'),
  require('../routes/settings.js'),
  require('../routes/import.js'),
];

// The page's own scripts, served from the app folder rather than inlined into the page.
const PAGE_SCRIPTS = new Set(['/app.js', '/clui.js', '/vendor/chess.js', '/js/main.js', '/js/domain/judge.js', '/js/domain/openings.js', '/js/domain/stats.js', '/data/openings.json']);
const IMPORT_LOGIC = path.join(__dirname, '..', 'import', 'normalize.js');

function createRouter(ctx) {
  return async (req, res) => {
    try {
      const host = (req.headers.host || '').toLowerCase();
      const port = ctx.port();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) { secHeaders(res); res.writeHead(403); return res.end(); }   // DNS-rebinding guard
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/' || u.pathname === '/index.html') {
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Security-Policy': ctx.index.csp }); return res.end(ctx.index.html);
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
        try { body = fs.readFileSync(file); }
        catch (e) { secHeaders(res); res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
        secHeaders(res); res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        return res.end(body);
      };
      if (u.pathname.startsWith('/js/') && u.pathname.endsWith('.js') && !u.pathname.includes('..')) return sendFile(path.join(ctx.root, u.pathname.slice(1)), MIME['.js']);
      if (PAGE_SCRIPTS.has(u.pathname)) return sendFile(path.join(ctx.root, u.pathname.slice(1)), MIME[path.extname(u.pathname)] || MIME['.js']);
      if (u.pathname === '/implib.js') return sendFile(IMPORT_LOGIC, MIME['.js']);   // one copy of the import logic, shared by server and page
      if (serveAsset(ctx.root, u.pathname, res, secHeaders)) return;
      if (!u.pathname.startsWith('/api/')) { secHeaders(res); res.writeHead(404); return res.end('Not found'); }
      const sfs = req.headers['sec-fetch-site'];
      if ((sfs && sfs !== 'same-origin' && sfs !== 'none') || (req.headers.origin && req.headers.origin !== `http://${host}`)) return json(res, 403, { error: 'forbidden' });
      if (!safeEq(req.headers['x-cl-token'] || '', ctx.token)) return json(res, 401, { error: 'unauthorized' });
      for (const route of routes) { if (await route(ctx, req, res, u)) return; }
      return json(res, 404, { error: 'not found' });
    } catch (e) {
      mapError(res, e);
    }
  };
}

module.exports = { createRouter };
