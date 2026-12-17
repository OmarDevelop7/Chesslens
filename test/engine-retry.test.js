'use strict';
// The "try again" button has to be able to succeed. It could not: a failed boot was cached for
// the life of the process. This drives a real server through a failed boot and a real retry.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { start } = require('../src/server/index.js');

const EXE = path.join(__dirname, '..', 'engine', process.platform === 'win32' ? 'stockfish.exe' : 'stockfish');
const have = fs.existsSync(EXE);

const call = (port, token, p, opt = {}) => fetch(`http://127.0.0.1:${port}${p}`, {
  ...opt, headers: { 'x-cl-token': token, 'content-type': 'application/json', ...(opt.headers || {}) }
});

test('a failed engine boot can be retried', { skip: have ? false : 'no engine binary in the tree' }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-retry-'));
  const missing = path.join(os.tmpdir(), 'no-such-stockfish');
  delete process.env.CL_ENGINE_PATH;

  const srv = await start({ root: path.join(__dirname, '..', 'app'), engine: missing, dataDir });
  try {
    const first = await call(srv.port, srv.token, '/api/info');
    assert.equal(first.status, 503, 'a missing binary is reported, not hidden');
    const body = await first.json();
    assert.match(body.message, /missing/i);

    process.env.CL_ENGINE_PATH = EXE;
    const again = await call(srv.port, srv.token, '/api/info');
    assert.equal(again.status, 200, 'the retry succeeds instead of replaying the old failure');
    const ok = await again.json();
    assert.ok(ok.name, 'an engine answered');
  } finally {
    delete process.env.CL_ENGINE_PATH;
    srv.close();
  }
});
