'use strict';
/* Serving the app's files to the one window that is allowed to load them. */
const fs = require('fs'), path = require('path');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const ASSET_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };
function serveAsset(root, pathname, res, secHeaders) {
  if (pathname === '/sounds/index.json') {   // lets the page load only the sound files that really exist (no 404 noise)
    secHeaders(res); let list = [];
    try { list = fs.readdirSync(path.join(root, 'sounds')).filter(f => /^(move|capture|castle|check|promote|checkmate|draw|stalemate|correct|wrong)\.(mp3|wav|ogg|m4a)$/.test(f)); } catch (e) { /* none */ }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(list)); return true;
  }
  // The two Stockfish builds the page falls back to. They are 4MB together, so they are files the
  // page fetches only when it needs them, not text it parses on every start.
  const e = /^\/engine\/(sf10\.js|sf19\.js|sf19-wasm\.b64)$/.exec(pathname);
  if (e) {
    const file = path.join(root, 'engine', e[1]);
    secHeaders(res);
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return true; }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(file)); return true;
  }
  // The page's own stylesheets and bundled fonts (design tokens, shell, Inter/Vazirmatn), and one
  // level of subdirectory under them for the bundled flags (assets/flags/xx.svg). The directory part
  // is letters, digits and dashes only, so no dot can appear in it and ".." cannot be spelled.
  const m = /^\/(assets|sounds|css|fonts)\/(?:([\w-]+)\/)?([\w.-]+)$/.exec(pathname); if (!m) return false;
  const dir = m[2] || '', name = m[3];
  const ext = name.split('.').pop().toLowerCase(), type = ASSET_EXT[ext], file = path.join(root, m[1], dir, name);
  secHeaders(res);
  if (!type || !file.startsWith(path.join(root, m[1]) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return true; }
  const h = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
  if (ext === 'svg') h['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
  res.writeHead(200, h); res.end(fs.readFileSync(file)); return true;
}

module.exports = { serveAsset, MIME, ASSET_EXT };
