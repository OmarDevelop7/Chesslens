'use strict';
// What the window is allowed to load, and what it is told when the answer is no. The route takes a
// root and a pathname, so each branch is driven here against a folder built for it.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { serveAsset } = require('../src/server/http/static.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-static-'));
fs.mkdirSync(path.join(root, 'sounds'), { recursive: true });
fs.mkdirSync(path.join(root, 'assets', 'flags'), { recursive: true });
fs.mkdirSync(path.join(root, 'engine'), { recursive: true });
fs.writeFileSync(path.join(root, 'sounds', 'move.mp3'), 'x');
fs.writeFileSync(path.join(root, 'sounds', 'notes.txt'), 'x');
fs.writeFileSync(path.join(root, 'assets', 'logo.png'), 'png');
fs.writeFileSync(path.join(root, 'assets', 'flags', 'eg.svg'), '<svg/>');
fs.writeFileSync(path.join(root, 'engine', 'sf19.js'), 'wasm');

const res = () => {
  const out = { code: 0, headers: {}, body: null, secure: 0 };
  out.writeHead = (c, h) => {
    out.code = c;
    Object.assign(out.headers, h || {});
  };
  out.end = b => {
    out.body = b === undefined ? null : b;
  };
  return out;
};
const sec = r => r.secure++;

test('the sound list only names files the page can play', () => {
  const r = res();
  assert.equal(serveAsset(root, '/sounds/index.json', r, sec), true);
  assert.equal(r.code, 200);
  assert.deepEqual(JSON.parse(String(r.body)), ['move.mp3']);
  assert.equal(r.secure, 1, 'and it carries the security headers');
});

test('the engine build is served as a file, and a missing one is a plain 404', () => {
  const ok = res();
  assert.equal(serveAsset(root, '/engine/sf19.js', ok, sec), true);
  assert.equal(ok.code, 200);
  assert.equal(ok.headers['Content-Type'], 'text/plain; charset=utf-8');
  const missing = res();
  assert.equal(serveAsset(root, '/engine/sf10.js', missing, sec), true);
  assert.equal(missing.code, 404);
});

test('an asset is served with its type, and an svg carries its own policy', () => {
  const png = res();
  assert.equal(serveAsset(root, '/assets/logo.png', png, sec), true);
  assert.equal(png.code, 200);
  assert.equal(png.headers['Content-Type'], 'image/png');
  const svg = res();
  assert.equal(serveAsset(root, '/assets/flags/eg.svg', svg, sec), true);
  assert.equal(svg.code, 200);
  assert.match(String(svg.headers['Content-Security-Policy']), /default-src 'none'/);
});

test('a file that is not there, or of a type the app does not ship, is a 404', () => {
  const gone = res();
  assert.equal(serveAsset(root, '/assets/nope.png', gone, sec), true);
  assert.equal(gone.code, 404);
  const odd = res();
  assert.equal(serveAsset(root, '/assets/thing.exe', odd, sec), true);
  assert.equal(odd.code, 404);
});

test('a path outside the four folders is not this route s business', () => {
  assert.equal(serveAsset(root, '/index.html', res(), sec), false);
  assert.equal(serveAsset(root, '/assets/../secrets.png', res(), sec), false, 'a dot cannot be spelled in the folder part');
  assert.equal(serveAsset(root, '/api/store', res(), sec), false);
});
