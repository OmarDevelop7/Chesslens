'use strict';
// The guards in front of everything else: the host, the token, the page, the modules, and the 404
// that comes after them. Each is a request through the router with a context built for it, so the
// answer is the status and the body a caller would really get.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { createRouter } = require('../src/server/http/router.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-router-'));
fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
fs.mkdirSync(path.join(root, 'js'), { recursive: true });
fs.writeFileSync(path.join(root, 'js', 'main.js'), 'export {};');

const ctx = {
  port: () => 7777,
  token: 'tok',
  root,
  index: { html: '<!doctype html>', csp: "default-src 'none'" },
  log: { note: () => {} }
};
const run = async (url, headers = {}) => {
  const out = { code: 0, headers: {}, body: null };
  const res = {
    writeHead: (c, h) => {
      out.code = c;
      Object.assign(out.headers, h || {});
    },
    setHeader: (k, v) => {
      out.headers[k] = v;
    },
    end: b => {
      out.body = b === undefined ? null : b;
    },
    on: () => {},
    destroyed: false
  };
  const req = { url, method: 'GET', headers: { host: '127.0.0.1:7777', ...headers }, on: () => {}, setEncoding: () => {} };
  await createRouter(ctx)(req, res);
  return out;
};

test('a request that did not arrive on the loopback host is refused', async () => {
  const r = await run('/', { host: 'evil.example' });
  assert.equal(r.code, 403);
});

test('a request without the token is refused, page or not', async () => {
  const r = await run('/');
  assert.equal(r.code, 401);
  assert.equal(JSON.parse(String(r.body)).error, 'unauthorized');
});

test('a browser visit with the one-time token is sent back to a clean url with a cookie', async () => {
  const r = await run('/?t=tok');
  assert.equal(r.code, 302);
  assert.equal(r.headers.Location, '/');
  assert.match(String(r.headers['Set-Cookie']), /cl_t=tok; HttpOnly; SameSite=Strict/);
});

test('the page and its modules are served with the token in the header', async () => {
  const page = await run('/', { 'x-cl-token': 'tok' });
  assert.equal(page.code, 200);
  assert.match(String(page.headers['Content-Security-Policy']), /default-src/);
  const mod = await run('/js/main.js', { 'x-cl-token': 'tok' });
  assert.equal(mod.code, 200);
  assert.equal(mod.headers['Content-Type'], 'text/javascript');
});

test('a module that is not there is a 404, not a hung response', async () => {
  const r = await run('/js/gone.js', { 'x-cl-token': 'tok' });
  assert.equal(r.code, 404);
  assert.equal(String(r.body), 'Not found');
});

test('the token can also arrive as the cookie the browser was given', async () => {
  const r = await run('/', { 'x-cl-token': '', cookie: 'other=1; cl_t=tok' });
  assert.equal(r.code, 200);
});

test('a route nobody owns answers 404', async () => {
  const r = await run('/api/nothing-here', { 'x-cl-token': 'tok' });
  assert.equal(r.code, 404);
  assert.equal(JSON.parse(String(r.body)).error, 'not found');
});
