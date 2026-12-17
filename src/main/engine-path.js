'use strict';
/* Where the bundled Stockfish lives: extraResources in a packaged build, the repo's engine/ folder
 * when running from source. */
const path = require('path');

function engineBinary(app) {
  const exe = process.platform === 'win32' ? 'stockfish.exe' : 'stockfish';
  return app.isPackaged ? path.join(process.resourcesPath, 'engine', exe) : path.join(__dirname, '..', '..', 'engine', exe);
}

module.exports = { engineBinary };
