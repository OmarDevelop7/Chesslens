'use strict';
/* Importing from the two allow-listed hosts, and the account card that goes with it. */
const { json } = require('../http/errors.js');
const { HTTP_FOR, USER_RE } = require('../net/upstream.js');

async function importing(ctx, req, res, u) {
  const P = u.pathname;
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
    const code = e.code || 'upstream';
    json(res, HTTP_FOR[code] || 502, { error: code, detail: String(e.message).slice(0, 80) });
  }
  return true;
}

module.exports = importing;
