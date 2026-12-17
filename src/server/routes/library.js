'use strict';
/* The library on disk, over HTTP: the list, the backup, one game at a time, a bulk restore, and the
 * wipe. Every size cap here is the cap the page already lives within. */
const { json, readBody } = require('../http/errors.js');

const GAME_ID_RE = /^[a-z0-9]{1,16}$/;
const MAX_GAME_BODY = 600000;
const MAX_GAMES_BODY = 24000000;

async function library(ctx, req, res, u) {
  const P = u.pathname, M = req.method, store = ctx.store;
  // The page has to be able to say when the library was recovered, moved aside or is read-only:
  // an empty list with no explanation reads as "my games are gone".
  if (P === '/api/store' && M === 'GET') {
    const out = store.index();
    out.notice = store.code() ? { code: store.code(), n: store.count() } : null;
    out.writable = store.writable();
    json(res, 200, out);
    return true;
  }
  if (P === '/api/export' && M === 'GET') { json(res, 200, store.exportAll()); return true; }
  if (P === '/api/game' && M === 'GET') {
    const id = u.searchParams.get('id') || '';
    if (!GAME_ID_RE.test(id)) { json(res, 400, { error: 'bad id' }); return true; }
    const g = store.game(id);
    if (g) json(res, 200, g); else json(res, 404, { error: 'not found' });
    return true;
  }
  if (P === '/api/game' && M === 'PUT') { store.putGame(JSON.parse(await readBody(req, MAX_GAME_BODY))); json(res, 200, { ok: 1 }); return true; }
  if (P === '/api/game' && M === 'DELETE') {
    const id = u.searchParams.get('id') || '';
    if (!GAME_ID_RE.test(id)) { json(res, 400, { error: 'bad id' }); return true; }
    store.delGame(id);
    json(res, 200, { ok: 1 });
    return true;
  }
  if (P === '/api/games' && M === 'PUT') { const n = store.putGames(JSON.parse(await readBody(req, MAX_GAMES_BODY))); json(res, 200, { ok: 1, n }); return true; }
  if (P === '/api/wipe' && M === 'POST') { store.wipe(); json(res, 200, { ok: 1 }); return true; }
  return false;
}

module.exports = library;
