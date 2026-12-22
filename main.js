'use strict';
// The desktop entry point, and nothing else: it wires the parts under src/main/ to the server under
// src/server/ and starts them. Each step lives in its own module so this file stays a table of
// contents: security.js (what the renderer may not do), window.js (geometry and the window),
// lifecycle.js (one instance, shutdown), engine-path.js (where Stockfish is).
const { app, ipcMain, net, safeStorage, utilityProcess } = require('electron');
const path = require('path');

const { engineBinary } = require('./src/main/engine-path.js');
const { sweep } = require('./src/main/engine-sweep.js');
const { startHost } = require('./src/main/host.js');
const { makeElectronFetch } = require('./src/main/electron-fetch.js');
const { lockDownWebContents, registerWindowCommands, refusePermissions, injectToken } = require('./src/main/security.js');
const { createWindow, initialBounds, persistBounds, SAVE_DELAY_MS } = require('./src/main/window.js');
const { install } = require('./src/main/lifecycle.js');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  return;
} // a second launch just focuses the window that is already open

let srv, win;
const getServer = () => srv;
const getWindow = () => win;

lockDownWebContents(app, getServer);
registerWindowCommands({ ipcMain, getWindow, getServer });
install(app, { getServer, getWindow });

app.whenReady().then(async () => {
  if (!gotLock) return;
  refusePermissions();
  const engine = engineBinary(app);
  // F07: an engine left behind by a killed run would sit on a core and on its hash until the
  // machine restarted. This runs before the pool starts, so it only ever sees engines from an
  // earlier run of this app, matched on this build's own binary path.
  sweep(engine, { log: m => console.log('engine sweep: ' + m) });
  const dataDir = app.getPath('userData');
  // F07: the server, the store and the engine pool live in their own process, so a slow restore or
  // a big save cannot freeze the title bar or the window. The key protection stays here, because
  // safeStorage exists only in the main process: the host asks for the key once, at startup.
  try {
    srv = await startHost({
      fork: () => utilityProcess.fork(path.join(__dirname, 'src/main/server-host.js'), [engine, dataDir, path.join(__dirname, 'app'), app.getVersion()]),
      safeStorage,
      // The server's network runs here, not in its own process: see src/main/remote-fetch.js.
      fetchUpstream: makeElectronFetch(net),
      log: m => console.log('server: ' + m),
      onRestart: info => {
        srv = { ...info, close: srv && srv.close };
        // The new host has a new port and a new token; the page is reloaded against both. What that
        // drops: anything typed into a field that has not been submitted, and an analysis in flight.
        // Everything saved is on disk already.
        if (win && !win.isDestroyed()) win.loadURL(`http://127.0.0.1:${info.port}/index.html`);
      },
      onFatal: err => {
        require('electron').dialog.showErrorBox('ChessLens could not start', String((err && err.message) || err) + '\n\nNothing in your library was changed.');
        app.quit();
      }
    });
  } catch (e) {
    // Without this the window never opens and the app looks like it did nothing at all: a data
    // folder it cannot write to, a port it cannot take. Say what happened and stop.
    require('electron').dialog.showErrorBox('ChessLens could not start', String((e && e.message) || e) + '\n\nNothing in your library was changed.');
    app.quit();
    return;
  }
  // The token is added by this session, not by the page: every request the app makes to its own
  // server carries it, and nothing in the page could leak it.
  injectToken({ session: require('electron').session, getServer });
  const b0 = initialBounds(app);
  win = createWindow(app, b0);
  const sendState = v => {
    if (win && !win.isDestroyed()) win.webContents.send('cl:state', v);
  };
  win.on('maximize', () => sendState(true));
  win.on('unmaximize', () => sendState(false));
  win.on('enter-full-screen', () => sendState(true));
  win.on('leave-full-screen', () => sendState(false));
  let saveT = null;
  const later = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => persistBounds(app, win), SAVE_DELAY_MS);
  };
  win.on('resize', later);
  win.on('move', later);
  win.on('maximize', () => persistBounds(app, win));
  win.on('unmaximize', () => persistBounds(app, win));
  win.on('close', () => persistBounds(app, win));
  win.once('ready-to-show', () => {
    if (b0.maximized) win.maximize();
    win.show();
  });
  win.loadURL(`http://127.0.0.1:${srv.port}/index.html`);
  win.webContents.on('did-finish-load', () => sendState(win.isMaximized()));
});
