'use strict';
/* The preferences. The cap is 1MB because the account cards carry chess.com avatars as base64. */
const { json, readBody } = require('../http/errors.js');

const MAX_SETTINGS_BODY = 1048576;

async function settings(ctx, req, res, u) {
  if (u.pathname !== '/api/settings' || req.method !== 'PUT') return false;
  ctx.store.setSettings(JSON.parse(await readBody(req, MAX_SETTINGS_BODY)));
  json(res, 200, { ok: 1 });
  return true;
}

module.exports = settings;
