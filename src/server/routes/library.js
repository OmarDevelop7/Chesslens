'use strict';
/* The library on disk, over HTTP: the list, the backup, one game at a time, a bulk restore, and the
 * wipe. Every size cap here is the cap the page already lives within. */
const path = require('path');
const { json, readBody } = require('../http/errors.js');
const { secHeaders } = require('../http/headers.js');

const GAME_ID_RE = /^[a-z0-9]{1,16}$/;
const MAX_GAME_BODY = 600000;
const MAX_GAMES_BODY = 24000000;

/* The backup, streamed. It is the one response that is as big as the whole library, so it is
 * written a game at a time: one game is read, handed to the socket and dropped before the next one
 * is touched. Collecting them first held every decrypted game plus a second copy of them as JSON
 * text in the server's memory at once, which is about 300MB at 5,000 games. */
async function sendExport(store, res) {
  const { settings } = store.index();
  const head = '{"v":1,"at":' + JSON.stringify(new Date().toISOString()) + ',"settings":' + JSON.stringify(settings) + ',"games":';
  let gone = false, first = true;
  secHeaders(res);
  // The page writes the games array to the file and nothing else, so it is told where the array
  // starts: the head is a fixed shape but its length depends on the settings it carries.
  res.writeHead(200, { 'Content-Type': 'application/json', 'x-cl-export-start': String(Buffer.byteLength(head)) });
  res.on('close', () => { gone = true; });
  /** @type {(s: string) => Promise<void>} */
  const put = (s) => new Promise((ok, no) => {
    if (gone || res.destroyed) return no(new Error('the page went away'));
    if (res.write(s)) return ok();
    // The socket is full. Waiting for it to drain before the next game is read is what keeps the
    // rest of the backup out of the server's memory.
    const drain = () => { res.off('close', close); ok(); };
    const close = () => { res.off('drain', drain); no(new Error('the page went away')); };
    res.once('drain', drain); res.once('close', close);
  });
  try {
    await put(head + '[');
    // The count of games that could not be read is only known at the end, so it is written last;
    // it is left out when it is zero, which is the shape this answer has always had.
    const { skipped } = await store.exportEach(async (text) => { await put((first ? '' : ',') + text); first = false; });
    res.end(']' + (skipped ? ',"skipped":' + skipped : '') + '}');
  } catch (e) {
    // Half a backup in the page's hands would look like a whole one, so the connection is dropped
    // and the page says the backup could not be made.
    res.destroy();
  }
}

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
  if (P === '/api/export' && M === 'GET') { await sendExport(store, res); return true; }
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
  // The way forward when the key cannot be opened here: keep the whole library in a folder beside
  // itself and start an empty one, instead of leaving the app read-only for ever.
  // Where the library would go, asked before anything moves: the page has to be able to say it
  // before the click that does it, and the folder it names is the one the POST below uses.
  if (P === '/api/library/set-aside' && M === 'GET') { const to = store.previewAside(); json(res, 200, { ok: 1, aside: path.basename(to), asidePath: to }); return true; }
  if (P === '/api/library/set-aside' && M === 'POST') { const to = store.setAside(); json(res, 200, { ok: 1, aside: path.basename(to), asidePath: to }); return true; }
  return false;
}

module.exports = library;
