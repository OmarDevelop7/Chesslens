'use strict';
// What the app calls the engine.
//
// The label beside the depth control was two strings written into the page by hand, so it named a
// version the page could not know. These tests hold the rule that replaced them: the name comes from
// the engine's own UCI "id name" answer, and a worker that never answers leaves the caller's own
// fallback in place instead of hanging the boot.
const test = require('node:test'),
  assert = require('node:assert');
const { engineName } = require('../app/js/services/engine-name.js');

// A worker that behaves the way a UCI engine does when it is asked `uci`.
const fakeWorker = (replies, { silent = false } = {}) => {
  const listeners = [];
  return {
    addEventListener: (type, fn) => {
      if (type === 'message') listeners.push(fn);
    },
    removeEventListener: (type, fn) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    postMessage: msg => {
      if (silent || msg !== 'uci') return;
      for (const line of replies) setTimeout(() => listeners.slice().forEach(fn => fn({ data: line })), 1);
    }
  };
};

test('the engine names itself, and the app uses that name', async () => {
  const w = fakeWorker(['id name Stockfish 19', 'id author the Stockfish developers', 'uciok']);
  assert.equal(await engineName(w), 'Stockfish 19');
});

test('a build that calls itself something else is reported as that, not as what the page expected', async () => {
  const w = fakeWorker(['id name Stockfish 17.1', 'uciok']);
  assert.equal(await engineName(w), 'Stockfish 17.1');
});

test('a silent worker does not hold the boot, and leaves the fallback alone', async () => {
  const started = Date.now();
  const name = await engineName(fakeWorker([], { silent: true }), 120);
  assert.equal(name, '', 'no answer means no name, so the caller keeps its own');
  assert.ok(Date.now() - started < 1000, 'and it gives up quickly: ' + (Date.now() - started) + 'ms');
});

test('a worker that cannot be asked at all is not an exception', async () => {
  const broken = {
    addEventListener: () => {
      throw new Error('gone');
    },
    postMessage: () => {}
  };
  assert.equal(await engineName(broken, 50), '');
});
