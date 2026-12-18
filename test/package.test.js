'use strict';
// electron-builder packs only the files package.json lists, and a module that is required but not
// listed fails at launch on the user's machine and nowhere in our tests. This walks the requires.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const seen = new Set(), need = new Set();
const walk = f => {
  if (seen.has(f)) return; seen.add(f);
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  for (const m of src.matchAll(/require\((['"])(\.\/[^'"]+)\1\)/g)) {
    let target = path.normalize(path.join(path.dirname(f), m[2]));
    if (!path.extname(target) && fs.existsSync(path.join(root, target + '.js'))) target += '.js';
    need.add(target);
    if (fs.existsSync(path.join(root, target))) walk(target);
  }
};
['main.js', 'preload.js', 'src/server/index.js'].forEach(walk);

// electron-builder always ships the manifest itself, whatever the files list says.
const ALWAYS = new Set(['package.json']);
const listed = f => ALWAYS.has(f) || pkg.build.files.some(pat => pat.endsWith('/**')
  ? f === pat.slice(0, -3) || f.startsWith(pat.slice(0, -2))
  : f === pat);

test('every module the app requires is in the packaged files', () => {
  const missing = [...need].filter(f => !listed(f));
  assert.deepEqual(missing, [], 'not in build.files: ' + missing.join(', '));
});

test('the engine files the page fetches are packaged', () => {
  for (const f of ['app/engine/sf10.js', 'app/engine/sf19.js', 'app/engine/sf19-wasm.b64'])
    assert.ok(fs.existsSync(path.join(root, f)), f + ' exists');
  assert.ok(listed('app/engine/sf10.js'), 'and is covered by build.files');
});

test('the server has no require that resolves outside the app folder', () => {
  assert.deepEqual([...need].filter(f => f.startsWith('..')), []);
});

// One source of truth for the version: package.json. The page is handed it in a meta tag by the
// server, and the app reads it from there, so a release bumps one number and nothing else.
test('the version the page shows comes from package.json', () => {
  const { buildIndex } = require('../src/server/http/csp.js');
  const { html } = buildIndex(path.join(root, 'app', 'index.html'), 'tok', pkg.version);
  assert.match(html, new RegExp('name="cl-version" content="' + pkg.version.replace(/\./g, '\\.') + '"'),
    'the page is served with the package version');
  const app = fs.readFileSync(path.join(root, 'app', 'app.js'), 'utf8');
  assert.ok(app.includes("meta[name=cl-version]"), 'the app reads the version from the page');
  assert.ok(!/VERSION\s*=\s*['"]\d+\.\d+\.\d+/.test(app), 'the app has no version of its own');
});
