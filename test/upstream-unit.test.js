'use strict';
// The one network layer, at the parts a real host cannot be asked to demonstrate on demand: a body
// that runs past its ceiling while it is still arriving, and the client string the app identifies
// itself with. The rest of this module is driven through a fake fetch in net.test.js.
const test = require('node:test'),
  assert = require('node:assert');
const { readCapped, UA, UA_FOR, MAX_TEXT, MAX_IMAGE } = require('../src/server/net/upstream.js');

const streamOf = (chunks, onCancel) => {
  let i = 0;
  return {
    getReader: () => ({
      read: async () => (i < chunks.length ? { done: false, value: Buffer.from(chunks[i++]) } : { done: true, value: undefined }),
      cancel: async () => {
        if (onCancel) onCancel();
      }
    })
  };
};

test('a body under the ceiling is read whole', async () => {
  const got = await readCapped({ body: streamOf(['abc', 'def']) }, 100);
  assert.equal(got.toString(), 'abcdef');
});

test('a body that passes the ceiling is stopped while it is still arriving', async () => {
  let cancelled = false;
  await assert.rejects(
    readCapped({ body: streamOf(['aaaa', 'bbbb', 'cccc'], () => (cancelled = true)) }, 6),
    e => /** @type {any} */ (e).code === 'too_large'
  );
  assert.equal(cancelled, true, 'the stream is cancelled rather than read to the end');
});

test('a response without a body stream is measured after it is read', async () => {
  assert.equal((await readCapped({ text: async () => 'short' }, 100)).toString(), 'short');
  await assert.rejects(readCapped({ text: async () => 'x'.repeat(200) }, 100), e => /** @type {any} */ (e).code === 'too_large');
});

test('the ceilings are the ones the import code is written against', () => {
  assert.equal(MAX_TEXT, 12000000);
  assert.equal(MAX_IMAGE, 90000);
});

test('the client identifies itself, with the version it is running', () => {
  assert.match(UA, /^ChessLens\/[\d.]+ \(\+https:\/\/github\.com\/OmarDevelop7\/Chesslens\)$/);
  assert.equal(UA_FOR('4.3.0'), 'ChessLens/4.3.0 (+https://github.com/OmarDevelop7/Chesslens)');
  assert.equal(UA_FOR(''), 'ChessLens/0.0.0 (+https://github.com/OmarDevelop7/Chesslens)');
});
