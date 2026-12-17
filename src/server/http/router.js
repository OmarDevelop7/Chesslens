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
const PAGE_SCRIPTS = new Set(['/app.js', '/clui.js', '/stats.js', '/openings.js', '/vendor/chess.js', '/js/main.js', '/data/openings.json']);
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
      if (u.pathname === '/analysis.js') {   // the judgement maths, in a file node's tests can require
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(ctx.root, 'analysis.js')));
      }
      if (PAGE_SCRIPTS.has(u.pathname)) {
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME[path.extname(u.pathname)] || MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(ctx.root, u.pathname.slice(1))));
      }
      if (u.pathname === '/implib.js') {   // one copy of the import logic, shared by server and page
        secHeaders(res); res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(IMPORT_LOGIC));
      }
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
