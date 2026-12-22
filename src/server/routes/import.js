'use strict';
/* Importing from the two allow-listed hosts, and the account card that goes with it. */
const { json } = require('../http/errors.js');
const { HTTP_FOR, USER_RE } = require('../net/upstream.js');

// eslint-disable-next-line max-depth -- the netcheck loop sits inside the route's guard
async function importing(ctx, req, res, u) {
  const P = u.pathname;
  // The question after a failed import: can this machine reach the two hosts at all? It asks through
  // the same net layer the import uses, so the answer is about this app on this machine - a browser
  // reaching chess.com says nothing about it.
  if (P === '/api/netcheck' && req.method === 'GET') {
    const out = {};
    for (const [key, site] of [['chesscom', 'c'], ['lichess', 'l']]) {
      try {
        const p = site === 'c' ? await ctx.imp.accountChesscom('hikaru') : await ctx.imp.accountLichess('DrNykterstein');
        out[key] = { ok: true, name: (p && (p.name || p.username)) || '' };
      } catch (e) {
        out[key] = { ok: false, code: e.code || 'upstream', detail: String(e.message).slice(0, 80) };
        if (ctx.log) ctx.log.note('netcheck ' + key + ' failed: ' + out[key].code + ' ' + out[key].detail);
      }
    }
    json(res, 200, out);
    return true;
  }
  if (!((P === '/api/import' || P === '/api/account') && req.method === 'GET')) return false;
  const site = u.searchParams.get('site'), user = u.searchParams.get('user') || '';
  if (!USER_RE.test(user) || (site !== 'c' && site !== 'l')) { json(res, 400, { error: 'bad_request' }); return true; }
  const imp = ctx.imp;
  try {
    if (P === '/api/account') {
      json(res, 200, site === 'c' ? await imp.accountChesscom(user) : await imp.accountLichess(user));
      return true;
    }
    json(res, 200, site === 'c' ? await imp.importChesscom(user, u.searchParams.get('page')) : await imp.importLichess(user, u.searchParams.get('before')));
  } catch (e) {
    const code = e.code || 'upstream', status = HTTP_FOR[code] || 502;
    // Written down, with the host and the status, because the person who reports an import failure
    // can only send what the app kept. rate_limited is logged as what it is, not as a network fault.
    if (ctx.log) ctx.log.note('import ' + site + ' code=' + code + ' status=' + status + ' detail=' + String(e.message).slice(0, 120));
    json(res, status, { error: code, detail: String(e.message).slice(0, 80) });
  }
  return true;
}

module.exports = importing;
