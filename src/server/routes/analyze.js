'use strict';
/* /api/analyze and /api/stop: the search itself, and the cancel that has to reach it. */
const { json, readBody } = require('../http/errors.js');

// Not a second rules engine: this only refuses a string that could not be a position at all, so a
// malformed request never reaches the engine. chess.js in the page owns legality.
const FEN_RE = /^[1-8pnbrqkPNBRQK\/]{15,90} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d{1,3} \d{1,4}$/;
const MAX_FEN_BODY = 2000;

async function analyze(ctx, req, res, u) {
  const P = u.pathname,
    M = req.method;
  if (P === '/api/analyze' && M === 'POST') {
    await ctx.bootEngine();
    const eng = ctx.engine();
    if (!eng) {
      json(res, 503, { error: 'no engine' });
      return true;
    }
    const j = JSON.parse(await readBody(req, MAX_FEN_BODY));
    if (!FEN_RE.test(String(j.fen))) {
      json(res, 400, { error: 'bad fen' });
      return true;
    }
    // F08: the ceiling comes from the engine profile - eco exists to keep a weak machine usable.
    const cap = typeof eng.depthCap === 'function' ? eng.depthCap() : 30;
    const depth = Math.max(1, Math.min(parseInt(j.depth, 10) || 18, cap));
    const movetime = Math.max(0, Math.min(parseInt(j.movetime, 10) || 0, 15000));
    // The renderer sends searchmoves as a UCI string ("e2e4"), so accepting only an array
    // dropped it silently: every played-move score came back as the position's best score,
    // and a move that walks into mate then reads as no loss at all.
    const raw = Array.isArray(j.searchmoves)
      ? j.searchmoves
      : typeof j.searchmoves === 'string' && j.searchmoves.trim()
        ? j.searchmoves.trim().split(/\s+/)
        : [];
    const sm = raw.filter(m => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)).slice(0, 64);
    try {
      json(res, 200, await eng.analyze(j.fen, depth, movetime, sm.length ? sm : undefined));
    } catch (e) {
      json(res, e.code === 'aborted' ? 409 : 500, { error: e.code === 'aborted' ? 'aborted' : 'engine' });
    }
    return true;
  }
  if (P === '/api/stop' && M === 'POST') {
    const eng = ctx.engine();
    if (eng) await eng.stop();
    json(res, 200, { ok: 1 });
    return true;
  }
  return false;
}

module.exports = analyze;
