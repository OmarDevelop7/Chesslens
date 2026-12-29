// @ts-nocheck - the fake child below is a hand-built stand-in for a utility process; its shapes are
// the point of the test, and typing them would only restate the real one badly.
'use strict';
// F07: the supervisor around the server process. A fake child stands in for the utility process so
// the restart policy can be exercised without forking anything.
const test = require('node:test'),
  assert = require('node:assert');
const { startHost } = require('../src/main/host.js');

// setTimeout rather than queueMicrotask/setImmediate: this project's lint config knows the one
// global and not the other two, and the ordering the test needs is "after this turn", which it gets.
const later = fn => setTimeout(fn, 0);

// A child that answers the way the real host does: it says how the key store looks, seals and
// unlocks, and reports ready with the port it was given.
function fakeChild({ port = 4321, token = 'tok-' + Math.random(), fail = null, ready = true } = {}) {
  /** @type {any} */ const handlers = { message: [], exit: [] };
  const sent = [];
  const child = /** @type {any} */ ({
    port,
    token,
    sent,
    killed: false,
    on(ev, fn) {
      (handlers[ev] = handlers[ev] || []).push(fn);
      return child;
    },
    postMessage(m) {
      sent.push(m);
      if (m.type === 'shutdown') return;
      const reply =
        m.type === 'key-store'
          ? { id: m.id, ok: true, data: true }
          : m.type === 'seal'
            ? { id: m.id, ok: true, data: Buffer.concat([Buffer.from('OS:'), Buffer.from(m.data)]) }
            : m.type === 'unlock'
              ? { id: m.id, ok: true, data: Buffer.from(m.data).slice(3) }
              : null;
      if (reply) later(() => handlers.message.forEach(fn => fn(reply)));
    },
    kill() {
      child.killed = true;
    },
    // test controls
    emitMessage(m) {
      handlers.message.forEach(fn => fn(m));
    },
    emitExit(code) {
      handlers.exit.forEach(fn => fn(code));
    },
    _ready: ready,
    _fail: fail
  });
  if (ready) later(() => child.emitMessage({ type: 'ready', port, token }));
  if (fail) later(() => child.emitMessage({ type: 'failed', message: fail.message, code: fail.code }));
  return child;
}

const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: s => Buffer.concat([Buffer.from('OS:'), Buffer.from(s)]),
  decryptString: b => Buffer.from(b).slice(3).toString()
};

test('a host that reports ready is returned with its port and token', async () => {
  const c = fakeChild({ port: 5000, token: 'abc' });
  const h = /** @type {any} */ (await startHost({ fork: () => c, safeStorage, onRestart() {}, onFatal() {} }));
  assert.equal(h.port, 5000);
  assert.equal(h.token, 'abc');
  h.close();
  assert.ok(
    c.sent.some(m => m.type === 'shutdown'),
    'closing asks the host to stop first'
  );
});

test('a host that never answers is a failed start, not a hang', async () => {
  const c = fakeChild({ ready: false });
  await assert.rejects(
    () => startHost({ fork: () => c, safeStorage, onRestart() {}, onFatal() {}, readyTimeout: 20, setTimer: (f, ms) => setTimeout(f, Math.min(ms, 20)) }),
    e => e.code === 'host_timeout'
  );
});

test('a host that says why it could not start carries that reason and code', async () => {
  const c = fakeChild({ ready: false, fail: { message: 'the key is locked', code: 'key_os_locked' } });
  await assert.rejects(
    () => startHost({ fork: () => c, safeStorage, onRestart() {}, onFatal() {} }),
    e => e.code === 'key_os_locked' && /locked/.test(e.message)
  );
});

// The supervisor uses one timer function for both the restart delays and the ready timeout, so the
// fake has to honour the delay: zero means "next tick", anything else means a real wait.
const timer = (f, ms) => (ms ? setTimeout(f, ms) : later(f));

test('an unexpected exit forks again and reloads against the new port and token', async () => {
  const made = [];
  const fork = () => {
    const c = fakeChild({ port: 5000 + made.length, token: 'tok-' + made.length });
    made.push(c);
    return c;
  };
  const reloaded = [];
  const h = await startHost({
    fork,
    safeStorage,
    delays: [0],
    setTimer: timer,
    onRestart: info => reloaded.push(info),
    onFatal: () => assert.fail('should not give up after one restart')
  });
  assert.equal(h.port, 5000);
  made[0].emitExit(1);
  // Wait for the observable result, not for a fixed number of milliseconds: the fork, the ready
  // handshake and the reload are three asynchronous steps, and 30ms of wall clock was enough on
  // Linux and not on the macOS runner, where the test failed on the machine instead of the code.
  // The bound is generous; the assertions afterwards are the same ones.
  const deadline = Date.now() + 2000;
  while (!reloaded.length && Date.now() < deadline) await new Promise(r => setTimeout(r, 5));
  assert.ok(reloaded.length, 'the window is told to reload');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(reloaded.length, 1, 'the window is told to reload once');
  assert.deepEqual(reloaded[0], { port: 5001, token: 'tok-1' });
  h.close();
});

test('after the allowed attempts it gives up and carries the last reason', async () => {
  const made = [];
  const fork = () => {
    const c = fakeChild({ port: 7000 + made.length });
    made.push(c);
    return c;
  };
  const fatals = [];
  const h = await startHost({
    fork,
    safeStorage,
    delays: [0, 0],
    setTimer: timer,
    onRestart: () => {
      made[made.length - 1].emitExit(9);
    }, // every new host dies too
    onFatal: e => fatals.push(e)
  });
  made[0].emitExit(9); // the first host dies too
  await new Promise(r => setTimeout(r, 60));
  assert.equal(fatals.length, 1, 'it stops trying');
  assert.match(fatals[0].message, /exited/, 'and says what happened');
  assert.equal(made.length, 3, 'one start and two restarts, no more');
  h.close();
});

test('the key never crosses the port except at startup, and only for seal and unlock', async () => {
  const c = fakeChild();
  await startHost({ fork: () => c, safeStorage, onRestart() {}, onFatal() {} });
  const types = c.sent.map(m => m.type);
  assert.deepEqual(
    types.filter(t => t !== 'shutdown'),
    [],
    'main answers, it does not ask'
  );
});

test('a body that runs past the ceiling is stopped in main, not measured afterwards', async () => {
  // The answer arrives as a stream. Main must stop reading the moment the caller's ceiling is
  // passed, cancel the stream, and tell the server process it was too large - not buffer the whole
  // thing, base64 it, and let the other process decide.
  let cancelled = false;
  const chunks = [new Uint8Array(8), new Uint8Array(8), new Uint8Array(8)];
  let i = 0;
  const fetchUpstream = async () => ({
    status: 200,
    rawHeaders: [],
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined }),
        cancel: async () => {
          cancelled = true;
        }
      })
    },
    arrayBuffer: async () => new ArrayBuffer(0)
  });
  const c = fakeChild({ port: 5001, token: 't' });
  const h = /** @type {any} */ (await startHost({ fork: () => c, safeStorage, fetchUpstream, onRestart() {}, onFatal() {} }));
  c.emitMessage({ type: 'fetch', id: 'q1', data: { id: 'q1', url: 'https://api.chess.com/x', cap: 10 } });
  await new Promise(r => setTimeout(r, 30));
  const answer = c.sent.find(m => m.id === 'q1');
  assert.ok(answer, 'the child was answered');
  assert.equal(answer.ok, false, 'and told the body was too large');
  assert.equal(answer.code, 'too_large');
  assert.equal(cancelled, true, 'the stream was cancelled rather than read to the end');
  h.close();
});

test('a body under the ceiling still crosses whole', async () => {
  const fetchUpstream = async () => ({
    status: 200,
    rawHeaders: [],
    body: { getReader: () => ({ read: (() => { let done = false; return async () => (done ? { done: true } : ((done = true), { done: false, value: new Uint8Array([104, 105]) })); })(), cancel: async () => {} }) },
    arrayBuffer: async () => new ArrayBuffer(0)
  });
  const c = fakeChild({ port: 5002, token: 't' });
  const h = /** @type {any} */ (await startHost({ fork: () => c, safeStorage, fetchUpstream, onRestart() {}, onFatal() {} }));
  c.emitMessage({ type: 'fetch', id: 'q2', data: { id: 'q2', url: 'https://api.chess.com/x', cap: 100 } });
  await new Promise(r => setTimeout(r, 30));
  const answer = c.sent.find(m => m.id === 'q2');
  assert.ok(answer && answer.ok, 'the answer came back');
  assert.equal(Buffer.from(answer.data.body, 'base64').toString(), 'hi', 'with the body intact');
  h.close();
});
