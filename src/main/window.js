'use strict';
/* The window: where it opens, how big it is allowed to be, and where the user left it last time. */
const fs = require('fs'), path = require('path');
const { BrowserWindow, screen } = require('electron');

const MIN_W = 420, MIN_H = 560, DEFAULT_W = 1180, DEFAULT_H = 800;
const SAVE_DELAY_MS = 400;

const statePath = app => path.join(app.getPath('userData'), 'window.json');
function readState(app) { try { const j = JSON.parse(fs.readFileSync(statePath(app), 'utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null; } }

const onScreen = b => screen.getAllDisplays().some(d => {
  const a = d.workArea;
  const ix = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
  const iy = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
  return ix >= 160 && iy >= 80;   // enough of it on a display to grab and drag
});

function initialBounds(app) {
  const s = readState(app), wa = screen.getPrimaryDisplay().workArea;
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

// The window itself. Frameless on Windows/Linux so the app draws its own chrome; macOS keeps its
// traffic lights (hiddenInset) because they are the platform's window controls, inset to sit in
// our header.
function createWindow(app, bounds) {
  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    minWidth: MIN_W, minHeight: MIN_H, title: 'ChessLens', backgroundColor: '#14161a', show: false,
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    frame: isMac, titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 15 } : undefined,
    webPreferences: { preload: path.join(__dirname, '..', '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: !app.isPackaged, spellcheck: false }
  });
  // A frameless window can be shown before the page has keyboard focus, and until it does, every
  // shortcut in the app is dead until the user clicks inside it. Giving the page focus whenever the
  // window gets it costs nothing and removes a Windows-only "the keys do not work" report.
  win.on('focus', () => {
    try {
      win.webContents.focus();
    } catch (e) {
      /* the window is going away */
    }
  });
  return win;
}

// Remember where the user leaves it; store the normal bounds while maximised.
function persistBounds(app, win) {
  if (!win || win.isDestroyed()) return;
  const b = win.isMaximized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
  try { fs.writeFileSync(statePath(app), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() })); } catch (e) {}
}

module.exports = { createWindow, initialBounds, persistBounds, readState, statePath, MIN_W, MIN_H, DEFAULT_W, DEFAULT_H, SAVE_DELAY_MS };
