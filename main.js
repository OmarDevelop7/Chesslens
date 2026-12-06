const { app, BrowserWindow, shell, session, safeStorage, net } = require('electron');
const path = require('path');
const { start } = require('./server');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();   // a second launch just focuses the window that is already open
let srv, win;
const OK_HOSTS = ['www.chess.com', 'chess.com', 'lichess.org', 'github.com'];

app.on('web-contents-created', (_, c) => {
  c.on('will-attach-webview', e => e.preventDefault());
  c.on('will-navigate', (e, url) => { if (!srv || !url.startsWith(`http://127.0.0.1:${srv.port}/`)) e.preventDefault(); });
  c.setWindowOpenHandler(({ url }) => {
    try { const u = new URL(url); if (u.protocol === 'https:' && OK_HOSTS.includes(u.hostname)) shell.openExternal(url); } catch (e) {}
    return { action: 'deny' };
  });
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
    width: 1280, height: 860, minWidth: 420, minHeight: 600, title: 'ChessLens', autoHideMenuBar: true, backgroundColor: '#14161a',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: !app.isPackaged, spellcheck: false }
  });
  win.loadURL(`http://127.0.0.1:${srv.port}/index.html`);
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { if (srv) srv.close(); app.quit(); });
