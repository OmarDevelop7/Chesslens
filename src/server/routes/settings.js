'use strict';
/* The preferences. The cap is 1MB because the account cards carry chess.com avatars as base64. */
const { json, readBody } = require('../http/errors.js');

const MAX_SETTINGS_BODY = 1048576;

async function settings(ctx, req, res, u) {
  if (u.pathname !== '/api/settings' || req.method !== 'PUT') return false;
  await ctx.store.setSettings(JSON.parse(await readBody(req, MAX_SETTINGS_BODY)));
  // The Light switch is a plan, not a preference the engine can read: applying it closes the
  // processes holding the old thread and hash counts, and the next analysis starts the new plan.
  const eng = ctx.engine();
  if (eng && typeof eng.setLight === 'function') eng.setLight(!!(ctx.store.index().settings || {}).light);
  json(res, 200, { ok: 1 });
  return true;
}

module.exports = settings;
