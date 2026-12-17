'use strict';
/* Serving the app to the one window that is allowed to load it: the page itself, its bundled
 * assets, and the response headers that keep everything else out. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');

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
  // The page's own stylesheets and bundled fonts (design tokens, shell, Inter/Vazirmatn).
  const m = /^\/(assets|sounds|css|fonts)\/([\w.-]+)$/.exec(pathname); if (!m) return false;
  const ext = m[2].split('.').pop().toLowerCase(), type = ASSET_EXT[ext], file = path.join(root, m[1], m[2]);
  secHeaders(res);
  if (!type || !file.startsWith(path.join(root, m[1]) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return true; }
  const h = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
  if (ext === 'svg') h['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
  res.writeHead(200, h); res.end(fs.readFileSync(file)); return true;
}

/* ---------------- http server ---------------- */
function secHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'); res.setHeader('Cache-Control', 'no-store');
}
function buildIndex(file, token, version) {
  // The HTML parser normalises CRLF and CR to LF before it tokenises, so the script text the
  // browser hashes for CSP is never the raw file text on a CRLF checkout (git on Windows,
  // core.autocrlf=true). Hash and serve the same normalised string or every inline-script
  // hash stops matching and the whole UI silently stays dead.
  const html = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').split('%%TOKEN%%').join(token)
    .split('%%VERSION%%').join(version || '');
  const hashes = []; html.replace(/<script(?![^>]*\b(?:type|src)\s*=)[^>]*>([\s\S]*?)<\/script>/g, (_, body) => { hashes.push(`'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`); return ''; });
  const csp = ["default-src 'none'", `script-src 'self' ${hashes.join(' ')} blob: 'wasm-unsafe-eval'`, 'worker-src blob:', "style-src 'self' 'unsafe-inline'", "img-src 'self' data: https://images.chesscomfiles.com https://*.chesscomfiles.com",
    "font-src 'self' data:", "media-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "object-src 'none'"].join('; ');
  return { html, csp };
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

module.exports = { serveAsset, secHeaders, buildIndex, safeEq, MIME, ASSET_EXT };
