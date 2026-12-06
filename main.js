const { app, BrowserWindow, shell, session, safeStorage, net, ipcMain } = require('electron');
const path = require('path');
const { start } = require('./server');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();   // a second launch just focuses the window that is already open
let srv, win;
const OK_HOSTS = ['www.chess.com', 'chess.com', 'lichess.org', 'github.com'];
const isMac = process.platform === 'darwin';

app.on('web-contents-created', (_, c) => {
  c.on('will-attach-webview', e => e.preventDefault());
  c.on('will-navigate', (e, url) => { if (!srv || !url.startsWith(`http://127.0.0.1:${srv.port}/`)) e.preventDefault(); });
  c.setWindowOpenHandler(({ url }) => {
    try { const u = new URL(url); if (u.protocol === 'https:' && OK_HOSTS.includes(u.hostname)) shell.openExternal(url); } catch (e) {}
    return { action: 'deny' };
  });
});

// Window commands from the page's own title bar.
ipcMain.on('cl:win', (_, action) => {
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
  srv = await start({ root: path.join(__dirname, 'app'), engine, dataDir: app.getPath('userData'), protect, fetch: (u, o) => net.fetch(u, o) });   // Chromium network stack: not blocked like plain Node fetch
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 420, minHeight: 600, title: 'ChessLens', backgroundColor: '#14161a',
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
  win.loadURL(`http://127.0.0.1:${srv.port}/index.html`);
  win.webContents.on('did-finish-load', () => sendState(win.isMaximized()));
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { if (srv) srv.close(); app.quit(); });
