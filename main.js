const { app, BrowserWindow, shell, session, safeStorage, net, ipcMain, screen, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { start } = require('./src/server/index.js');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); return; }   // a second launch just focuses the window that is already open
let srv, win;
const OK_HOSTS = ['www.chess.com', 'chess.com', 'lichess.org', 'github.com'];
const isMac = process.platform === 'darwin';

// ---------- window geometry ----------
// First open: a comfortable window that fits a laptop screen, centred. After that
// the size and position the user left it at, as long as it still lands on a screen.
const statePath = () => path.join(app.getPath('userData'), 'window.json');
function readState() { try { const j = JSON.parse(fs.readFileSync(statePath(), 'utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null } }
const MIN_W = 420, MIN_H = 560, DEFAULT_W = 1180, DEFAULT_H = 800;
const onScreen = b => screen.getAllDisplays().some(d => {
  const a = d.workArea;
  const ix = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
  const iy = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
  return ix >= 160 && iy >= 80;   // enough of it on a display to grab and drag
});
function initialBounds() {
  const s = readState(), wa = screen.getPrimaryDisplay().workArea;
  if (s && s.width > 0 && s.height > 0 && onScreen(s)) {
    const a = screen.getDisplayMatching(s).workArea;   // the display it was last on
    const width = Math.max(MIN_W, Math.min(Math.round(s.width), a.width));
    const height = Math.max(MIN_H, Math.min(Math.round(s.height), a.height));
    const x = Math.min(Math.max(Math.round(s.x), a.x), a.x + a.width - width);
    const y = Math.min(Math.max(Math.round(s.y), a.y), a.y + a.height - height);
    return { x, y, width, height, maximized: !!s.maximized };
  }
  // never larger than the screen it opens on, and never smaller than the minimum
  const width = Math.max(MIN_W, Math.min(DEFAULT_W, Math.round(wa.width * 0.92)));
  const height = Math.max(MIN_H, Math.min(DEFAULT_H, Math.round(wa.height * 0.92)));
  return { width, height, x: Math.round(wa.x + (wa.width - width) / 2), y: Math.round(wa.y + (wa.height - height) / 2), maximized: false };
}

app.on('web-contents-created', (_, c) => {
  c.on('will-attach-webview', e => e.preventDefault());
  c.on('will-navigate', (e, url) => { if (!srv || !url.startsWith(`http://127.0.0.1:${srv.port}/`)) e.preventDefault(); });
  c.setWindowOpenHandler(({ url }) => {
    try { const u = new URL(url); if (u.protocol === 'https:' && OK_HOSTS.includes(u.hostname)) shell.openExternal(url); } catch (e) {}
    return { action: 'deny' };
  });
});

// Window commands from the page's own title bar. Only our page may send them: a message from any
// other frame (a redirected window, a page that got its way in) is ignored.
const fromOurPage = e => {
  try {
    const f = e && e.senderFrame;
    if (!f || !srv) return false;
    const u = new URL(f.url);
    return u.hostname === '127.0.0.1' && u.port === String(srv.port);
  } catch (_) { return false; }
};
ipcMain.on('cl:win', (e, action) => {
  if (!fromOurPage(e)) return;
  if (!win || win.isDestroyed()) return;
  if (action === 'min') win.minimize();
  else if (action === 'max') { win.isMaximized() || win.isFullScreen() ? win.unmaximize() : win.maximize(); }
  else if (action === 'close') win.close();
});

app.whenReady().then(async () => {
  if (!gotLock) return;
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  const exe = process.platform === 'win32' ? 'stockfish.exe' : 'stockfish';
  const engine = app.isPackaged ? path.join(process.resourcesPath, 'engine', exe) : path.join(__dirname, 'engine', exe);
  const protect = safeStorage.isEncryptionAvailable()
    ? { enc: b => safeStorage.encryptString(b.toString('base64')), dec: b => Buffer.from(safeStorage.decryptString(b), 'base64') } : undefined;
  try {
    srv = await start({ root: path.join(__dirname, 'app'), engine, dataDir: app.getPath('userData'), protect, version: app.getVersion(), fetch: (u, o) => net.fetch(u, o) });   // Chromium network stack: not blocked like plain Node fetch
  } catch (e) {
    // Without this the window never opens and the app looks like it did nothing at all: a data
    // folder it cannot write to, a port it cannot take. Say what happened and stop.
    dialog.showErrorBox('ChessLens could not start', String((e && e.message) || e) + '\n\nNothing in your library was changed.');
    app.quit();
    return;
  }
  const b0 = initialBounds();
  win = new BrowserWindow({
    x: b0.x, y: b0.y, width: b0.width, height: b0.height,
    minWidth: MIN_W, minHeight: MIN_H, title: 'ChessLens', backgroundColor: '#14161a', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    // Frameless on Windows/Linux so the app draws its own chrome. macOS keeps its traffic lights
    // (hiddenInset) because they are the platform's window controls, inset to sit in our header.
    frame: isMac, titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 15 } : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: !app.isPackaged, spellcheck: false }
  });
  const sendState = v => { if (win && !win.isDestroyed()) win.webContents.send('cl:state', v); };
  win.on('maximize', () => sendState(true));
  win.on('unmaximize', () => sendState(false));
  win.on('enter-full-screen', () => sendState(true));
  win.on('leave-full-screen', () => sendState(false));
  // remember where the user leaves it; store the normal bounds while maximised
  let saveT = null;
  const persist = () => {
    if (!win || win.isDestroyed()) return;
    const b = win.isMaximized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
    try { fs.writeFileSync(statePath(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() })); } catch (e) {}
  };
  const later = () => { clearTimeout(saveT); saveT = setTimeout(persist, 400); };
  win.on('resize', later); win.on('move', later);
  win.on('maximize', persist); win.on('unmaximize', persist); win.on('close', persist);

  win.once('ready-to-show', () => { if (b0.maximized) win.maximize(); win.show(); });
  win.loadURL(`http://127.0.0.1:${srv.port}/index.html`);
  win.webContents.on('did-finish-load', () => sendState(win.isMaximized()));
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
// Never strand the engine: if the app goes down for any reason, the child goes with it.
// A stockfish left behind would sit on a core and on the hash it was given.
const shutdown = () => { try { if (srv) srv.close(); } catch (e) {} };
process.on('exit', shutdown);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { shutdown(); process.exit(0); });
app.on('before-quit', shutdown);
app.on('window-all-closed', () => { shutdown(); app.quit(); });
