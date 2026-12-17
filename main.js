'use strict';
// The desktop entry point, and nothing else: it wires the parts under src/main/ to the server under
// src/server/ and starts them. Each step lives in its own module so this file stays a table of
// contents: security.js (what the renderer may not do), window.js (geometry and the window),
// lifecycle.js (one instance, shutdown), engine-path.js (where Stockfish is).
const { app, ipcMain, safeStorage, net } = require('electron');
const path = require('path');

const { start } = require('./src/server/index.js');
const { engineBinary } = require('./src/main/engine-path.js');
const { lockDownWebContents, registerWindowCommands, refusePermissions, keyProtection } = require('./src/main/security.js');
const { createWindow, initialBounds, persistBounds, SAVE_DELAY_MS } = require('./src/main/window.js');
const { install } = require('./src/main/lifecycle.js');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); return; }   // a second launch just focuses the window that is already open

let srv, win;
const getServer = () => srv;
const getWindow = () => win;

lockDownWebContents(app, getServer);
registerWindowCommands({ ipcMain, getWindow, getServer });
install(app, { getServer, getWindow });

app.whenReady().then(async () => {
  if (!gotLock) return;
  refusePermissions();
  try {
    srv = await start({
      root: path.join(__dirname, 'app'),
      engine: engineBinary(app),
      dataDir: app.getPath('userData'),
      protect: keyProtection(safeStorage),
      version: app.getVersion(),
      fetch: (u, o) => net.fetch(u, o),   // Chromium network stack: not blocked like plain Node fetch
    });
  } catch (e) {
    // Without this the window never opens and the app looks like it did nothing at all: a data
    // folder it cannot write to, a port it cannot take. Say what happened and stop.
    require('electron').dialog.showErrorBox('ChessLens could not start', String((e && e.message) || e) + '\n\nNothing in your library was changed.');
    app.quit();
    return;
  }
  const b0 = initialBounds(app);
  win = createWindow(app, b0);
  const sendState = v => { if (win && !win.isDestroyed()) win.webContents.send('cl:state', v); };
  win.on('maximize', () => sendState(true));
  win.on('unmaximize', () => sendState(false));
  win.on('enter-full-screen', () => sendState(true));
  win.on('leave-full-screen', () => sendState(false));
  let saveT = null;
  const later = () => { clearTimeout(saveT); saveT = setTimeout(() => persistBounds(app, win), SAVE_DELAY_MS); };
  win.on('resize', later); win.on('move', later);
  win.on('maximize', () => persistBounds(app, win)); win.on('unmaximize', () => persistBounds(app, win)); win.on('close', () => persistBounds(app, win));
  win.once('ready-to-show', () => { if (b0.maximized) win.maximize(); win.show(); });
  win.loadURL(`http://127.0.0.1:${srv.port}/index.html`);
  win.webContents.on('did-finish-load', () => sendState(win.isMaximized()));
});
