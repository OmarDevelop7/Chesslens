'use strict';
/* /api/info: the one route that waits for the engine, because it is the route that reports on it. */
const { json } = require('../http/errors.js');

async function info(ctx, req, res, u) {
  if (u.pathname !== '/api/info' || req.method !== 'GET') return false;
  await ctx.bootEngine();
  const eng = ctx.engine();
  if (eng)
    json(res, 200, {
      name: eng.name,
      threads: eng.threads,
      hash: eng.hash,
      pool: eng.size,
      cores: eng.cores,
      secure: !!ctx.secure(),
      // form: 'os' | 'raw' | '' ; migration: 'migrated' | 'no-store' | a failure word; created: this
      // launch made the library. Words only - the route never carries key material.
      key: ctx.keyState ? ctx.keyState() : null
    });
  else json(res, 503, { error: 'engine_failed', message: ctx.engineError() || 'the engine is not running' });
  return true;
}

module.exports = info;
