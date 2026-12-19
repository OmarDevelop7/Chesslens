'use strict';
/* Everything the renderer is not allowed to do: no webviews, no navigating away, no popups except
 * four hosts opened in the system browser, no permissions of any kind, and window commands that
 * only answer our own page. Also the key protection the store uses when the OS offers one. */
const { shell, session } = require('electron');
const OK_HOSTS = ['www.chess.com', 'chess.com', 'lichess.org', 'github.com'];

function lockDownWebContents(app, getServer) {
  app.on('web-contents-created', (_, c) => {
    c.on('will-attach-webview', e => e.preventDefault());
    c.on('will-navigate', (e, url) => {
      const srv = getServer();
      if (!srv || !url.startsWith(`http://127.0.0.1:${srv.port}/`)) e.preventDefault();
    });
    c.setWindowOpenHandler(({ url }) => {
      try {
        const u = new URL(url);
        if (u.protocol === 'https:' && OK_HOSTS.includes(u.hostname)) shell.openExternal(url);
      } catch (e) {}
      return { action: 'deny' };
    });
  });
}

// Window commands from the page's own title bar. Only our page may send them: a message from any
// other frame (a redirected window, a page that got its way in) is ignored.
function fromOurPage(e, getServer) {
  try {
    const f = e && e.senderFrame,
      srv = getServer();
    if (!f || !srv) return false;
    const u = new URL(f.url);
    return u.hostname === '127.0.0.1' && u.port === String(srv.port);
  } catch (_) {
    return false;
  }
}

function registerWindowCommands({ ipcMain, getWindow, getServer }) {
  ipcMain.on('cl:win', (e, action) => {
    if (!fromOurPage(e, getServer)) return;
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    if (action === 'min') win.minimize();
    else if (action === 'max') {
      win.isMaximized() || win.isFullScreen() ? win.unmaximize() : win.maximize();
    } else if (action === 'close') win.close();
  });
}

// F03: the page never holds the token, so the app's own session adds it to every request it makes
// to the local server. Scoped to that exact origin: nothing else this process ever fetches gets it.
function injectToken({ session: ses, getServer }) {
  ses.defaultSession.webRequest.onBeforeSendHeaders((details, cb) => {
    const srv = getServer();
    try {
      if (srv && details.url.startsWith(`http://127.0.0.1:${srv.port}/`)) details.requestHeaders['x-cl-token'] = srv.token;
    } catch (e) {
      /* a request that cannot be read goes out without the header and is refused */
    }
    cb({ requestHeaders: details.requestHeaders });
  });
}

function refusePermissions() {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

// The key file is encrypted by the OS when the OS offers it, and left as raw bytes when it does not.
function keyProtection(safeStorage) {
  return safeStorage.isEncryptionAvailable()
    ? { enc: b => safeStorage.encryptString(b.toString('base64')), dec: b => Buffer.from(safeStorage.decryptString(b), 'base64') }
    : undefined;
}

module.exports = { lockDownWebContents, registerWindowCommands, refusePermissions, injectToken, keyProtection, OK_HOSTS };
