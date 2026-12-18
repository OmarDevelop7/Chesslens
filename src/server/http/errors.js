'use strict';
/* The JSON reply helper, the body reader with its size cap, and the one place an error becomes a
 * status code. Routes throw and let this decide, so the mapping stays in one place. */
const { secHeaders } = require('./headers.js');

const json = (res, code, o) => { secHeaders(res); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

// Read a request body, but never drop the connection on the client: an oversize body is
// answered with 413 and the rest of it is drained, so the page sees a real status instead
// of a network error.
const readBody = (req, max) => new Promise((ok, no) => {
  const chunks = []; let n = 0, over = false;
  req.on('data', c => {
    if (over) return;
    chunks.push(c); n += c.length;
    if (n > max) { over = true; const e = new Error('too large'); e.code = 'too_large'; no(e); }
  });
  // Decode once, at the end: decoding chunk by chunk splits multi-byte UTF-8 characters
  // across reads and turns them into U+FFFD.
  req.on('end', () => { if (!over) ok(Buffer.concat(chunks).toString('utf8')); });
  req.on('error', e => { if (!over) no(e); });
});

const mapError = (res, e) => {
  try {
    if (e && e.code === 'too_large') { res.setHeader('Connection', 'close'); return json(res, 413, { error: 'too_large' }); }
    if (e instanceof SyntaxError) return json(res, 400, { error: 'bad json' });
    if (e && (e.code === 'bad_settings' || e.code === 'bad_game')) return json(res, 400, { error: e.code });
    // The game file is still there, so the delete did not happen and the page must keep the row.
    // 409 says "the state would not allow it" rather than "the app broke".
    if (e && e.code === 'delete_failed') return json(res, 409, { error: e.code });
    json(res, 500, { error: String(e.message).slice(0, 80) });
  } catch (_) {}
};

module.exports = { json, readBody, mapError };
