'use strict';
/* The token check. Compared in constant time so a wrong token cannot be found one byte at a time. */
const crypto = require('crypto');

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

module.exports = { safeEq };
