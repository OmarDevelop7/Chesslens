'use strict';
/* The page and the policy it is served with: the CSP hashes are computed from the HTML actually
 * served, so an inline script and its hash can never disagree. */
const fs = require('fs'),
  crypto = require('crypto');

function buildIndex(file, token, version) {
  // The HTML parser normalises CRLF and CR to LF before it tokenises, so the script text the
  // browser hashes for CSP is never the raw file text on a CRLF checkout (git on Windows,
  // core.autocrlf=true). Hash and serve the same normalised string or every inline-script
  // hash stops matching and the whole UI silently stays dead.
  // The token is not substituted into the page any more (F03): the page never sees it, so a served
  // body cannot leak it and the CSP hashes do not change with it.
  const html = fs
    .readFileSync(file, 'utf8')
    .replace(/\r\n?/g, '\n')
    .split('%%VERSION%%')
    .join(version || '');
  const hashes = [];
  html.replace(/<script(?![^>]*\b(?:type|src)\s*=)[^>]*>([\s\S]*?)<\/script>/g, (_, body) => {
    hashes.push(`'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`);
    return '';
  });
  // The hash list is empty now that nothing is inline, so the directive is written without a
  // dangling space and the policy says exactly what it means: only our own scripts.
  const ownScripts = hashes.length ? `'self' ${hashes.join(' ')}` : "'self'";
  const csp = [
    "default-src 'none'",
    `script-src ${ownScripts} blob: 'wasm-unsafe-eval'`,
    'worker-src blob:',
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://images.chesscomfiles.com https://*.chesscomfiles.com",
    "font-src 'self' data:",
    "media-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'"
  ].join('; ');
  return { html, csp };
}

module.exports = { buildIndex };
