'use strict';
/* One small rotating log, for the failures a person can hit and a maintainer has to be able to read
 * afterwards: which host, what it answered, what the app made of it. Three files of 1 MB, oldest
 * dropped. No secrets: the caller passes a line it has already built, and nothing here reads state.
 */
const fs = require('fs'), path = require('path');
const MAX = 1048576, KEEP = 3;

function makeLog(dir) {
  const at = path.join(dir, 'logs', 'chesslens.log');
  const rotate = () => {
    try {
      if (!fs.existsSync(at) || fs.statSync(at).size < MAX) return;
      for (let i = KEEP - 1; i >= 1; i--) {
        const from = i === 1 ? at : at + '.' + (i - 1), to = at + '.' + i;
        if (fs.existsSync(from)) fs.renameSync(from, to);
      }
    } catch (e) {
      /* a log that cannot rotate must not stop the app */
    }
  };
  return {
    at,
    note(line) {
      try {
        fs.mkdirSync(path.dirname(at), { recursive: true });
        rotate();
        fs.appendFileSync(at, new Date().toISOString() + ' ' + String(line).replace(/[\r\n]+/g, ' ').slice(0, 400) + '\n');
      } catch (e) {
        /* logging is never the reason something fails */
      }
    }
  };
}

module.exports = { makeLog };
