'use strict';
/* The process: one instance at a time, the shutdown that must never strand the engine, and the
 * second launch that should only raise the window that is already open. */
function install(app, { getServer, getWindow }) {
  const shutdown = () => { try { const srv = getServer(); if (srv) srv.close(); } catch (e) {} };
  app.on('second-instance', () => { const win = getWindow(); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  // Never strand the engine: if the app goes down for any reason, the child goes with it.
  // A stockfish left behind would sit on a core and on the hash it was given.
  process.on('exit', shutdown);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { shutdown(); process.exit(0); });
  app.on('before-quit', shutdown);
  app.on('window-all-closed', () => { shutdown(); app.quit(); });
  return { shutdown };
}

module.exports = { install };
