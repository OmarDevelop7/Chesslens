'use strict';
// The log exists so a failure a person hit can be read afterwards, which only works if three things
// hold: the line is written where the next run will look, a line with a newline in it cannot forge a
// second entry, and the file cannot grow without bound. All three are checked here on a temp folder.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { makeLog } = require('../src/server/log.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cl-log-'));

test('a note lands in logs/chesslens.log with a time in front of it', () => {
  const dir = tmp();
  const log = makeLog(dir);
  assert.strictEqual(log.at, path.join(dir, 'logs', 'chesslens.log'), 'the path is the one the app reports');
  log.note('netcheck chesscom failed: upstream timeout');
  const text = fs.readFileSync(log.at, 'utf8');
  assert.match(text, /^\d{4}-\d\d-\d\dT[\d:.]+Z netcheck chesscom failed: upstream timeout\n$/, 'one line, stamped, nothing else');
});

test('a line with newlines in it stays one line', () => {
  const dir = tmp();
  const log = makeLog(dir);
  log.note('first\r\nsecond\nthird');
  const lines = fs.readFileSync(makeLog(dir).at, 'utf8').trimEnd().split('\n');
  assert.strictEqual(lines.length, 1, 'a multi-line value cannot forge extra entries');
  assert.match(lines[0], /first second third$/);
});

test('a long line is cut at 400 characters, not written whole', () => {
  const dir = tmp();
  const log = makeLog(dir);
  log.note('x'.repeat(2000));
  const body = fs.readFileSync(log.at, 'utf8').split(' ').slice(1).join(' ').trimEnd();
  assert.strictEqual(body.length, 400, 'the cap is 400 characters of content');
});

test('at a megabyte the file rotates instead of growing forever', () => {
  const dir = tmp();
  const log = makeLog(dir);
  fs.mkdirSync(path.dirname(log.at), { recursive: true });
  fs.writeFileSync(log.at, 'y'.repeat(1048576));
  log.note('after the cap');
  assert.ok(fs.existsSync(log.at + '.1'), 'the full file is kept as .1');
  assert.ok(fs.statSync(log.at).size < 4096, 'and the live file starts again');
  assert.match(fs.readFileSync(log.at, 'utf8'), /after the cap/);
});

test('a rotation that cannot rename is swallowed, and the app carries on', () => {
  const dir = tmp();
  const log = makeLog(dir);
  fs.mkdirSync(path.dirname(log.at), { recursive: true });
  fs.writeFileSync(log.at, 'y'.repeat(1048576));
  // The OS refusing the rename is what is under test, and a read-only folder only says that on
  // POSIX: Windows ignores the mode and renames anyway. So the refusal is made explicit here.
  const real = fs.renameSync;
  fs.renameSync = () => { throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); };
  try {
    assert.doesNotThrow(() => log.note('the folder is read-only'));
  } finally {
    fs.renameSync = real;
  }
  assert.ok(!fs.existsSync(log.at + '.1'), 'nothing rotated');
  assert.ok(fs.statSync(log.at).size > 1048576, 'the note landed on top of the full file instead');
});

test('a log that cannot be written does not throw', () => {
  const dir = tmp();
  // A plain file where the logs folder should be: mkdir fails, and the app must not care.
  fs.writeFileSync(path.join(dir, 'logs'), 'not a folder');
  const log = makeLog(dir);
  assert.doesNotThrow(() => log.note('this cannot land anywhere'));
});
