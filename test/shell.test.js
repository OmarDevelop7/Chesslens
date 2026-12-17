'use strict';
// The window is the other half of the security story, and it has no runtime test: it needs a
// display. These checks read the shell's source for the settings that must not quietly change.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
// The shell is main.js plus the modules it wires together under src/main/. Reading them as one
// body keeps these checks about behaviour rather than about which file a line lives in.
const main = ['main.js', ...fs.readdirSync(path.join(root, 'src', 'main')).filter(f => f.endsWith('.js')).map(f => path.join('src', 'main', f))]
  .map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');

test('the window keeps the renderer away from node', () => {
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /webSecurity:\s*true/);
  assert.ok(!/nodeIntegration:\s*true/.test(main), 'node is never handed to the page');
  assert.ok(!/webSecurity:\s*false/.test(main), 'web security is never turned off');
  assert.ok(!/allowRunningInsecureContent/.test(main));
});

test('the page cannot navigate away or open a window', () => {
  assert.match(main, /will-navigate/, 'navigation is guarded');
  assert.match(main, /setWindowOpenHandler/, 'new windows are denied');
  assert.match(main, /action:\s*'deny'/);
  assert.match(main, /will-attach-webview/, 'webviews are refused');
});

test('every permission is refused', () => {
  assert.match(main, /setPermissionRequestHandler\([^)]*\)\s*=>\s*cb\(false\)/s);
  assert.match(main, /setPermissionCheckHandler\(\(\)\s*=>\s*false\)/);
});

test('the window commands only answer our own page', () => {
  assert.match(main, /ipcMain\.on\('cl:win'/, 'the window channel exists');
  assert.match(main, /fromOurPage\(e,/, 'and checks who is asking');
});

test('a server that cannot start says so instead of leaving an empty screen', () => {
  assert.match(main, /dialog\.showErrorBox/);
});

test('the bridge exposes window commands and nothing else', () => {
  const exposed = [...preload.matchAll(/^\s{2}(\w+):/gm)].map(m => m[1]);
  assert.deepEqual(exposed.sort(), ['close', 'max', 'min', 'onState', 'platform'], 'the bridge surface: ' + exposed.join(', '));
  assert.equal((preload.match(/require\(/g) || []).length, 1, 'only electron is required');
  assert.match(preload, /require\('electron'\)/);
  assert.ok(!/ipcRenderer\.(invoke|sendSync)/.test(preload), 'no synchronous or two-way channel');
});
