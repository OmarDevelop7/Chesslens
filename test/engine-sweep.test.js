// @ts-nocheck - these fakes stand in for a process table and a credential store; the shapes are
// the point of the test.
'use strict';
// F07: the sweep that turns "an engine orphaned until the machine restarts" into "until the next
// launch". The process table is injected so the rules can be exercised without spawning anything.
const test = require('node:test'),
  assert = require('node:assert');
const { pickOrphans, sweep } = require('../src/main/engine-sweep.js');

const EXE = '/opt/chesslens/resources/engine/stockfish';

test('an engine whose parent is gone is swept, and only that one', () => {
  const procs = [
    { pid: 10, ppid: 1, exe: EXE }, // reparented to init: the app that started it is gone
    { pid: 11, ppid: 10, exe: EXE }, // its parent is still in the table: left for the next launch
    { pid: 12, ppid: 999, exe: EXE }, // parent not in the table any more
    { pid: 13, ppid: 500, exe: EXE }, // a live parent that is in the table
    { pid: 500, ppid: 1, exe: '/usr/bin/node' }, // that live parent
    { pid: 14, ppid: 1, exe: '/usr/bin/stockfish' } // a stockfish from somewhere else, not ours to touch
  ];
  assert.deepEqual(pickOrphans(procs, EXE), [10, 12]);
});

test('a process whose path only looks similar is not ours', () => {
  const procs = [
    { pid: 20, ppid: 1, exe: EXE + '-old' },
    { pid: 21, ppid: 1, exe: '/opt/chesslens/resources/engine/stockfish2' }
  ];
  assert.deepEqual(pickOrphans(procs, EXE), []);
});

test('the sweep never kills this process, whatever the table says', () => {
  const procs = [{ pid: process.pid, ppid: 1, exe: EXE }];
  assert.deepEqual(pickOrphans(procs, EXE), []);
});

test('the sweep reports what it stopped, and one failure does not stop the rest', () => {
  const killed = [];
  const lines = [];
  const procs = [
    { pid: 30, ppid: 1, exe: EXE },
    { pid: 31, ppid: 1, exe: EXE }
  ];
  const out = sweep(EXE, {
    list: () => procs,
    kill: pid => {
      if (pid === 30) throw new Error('not permitted');
      killed.push(pid);
    },
    log: l => lines.push(l)
  });
  assert.deepEqual(out, [31], 'the one it could stop');
  assert.ok(
    lines.some(l => /30/.test(l)),
    'the one it could not stop is named'
  );
  assert.ok(
    lines.some(l => /1 engine/.test(l)),
    'and the sweep says what it did'
  );
});

test('a process table it cannot read does not stop the app from starting', () => {
  const lines = [];
  const out = sweep(EXE, {
    list: () => {
      throw new Error('no /proc');
    },
    kill: () => {},
    log: l => lines.push(l)
  });
  assert.deepEqual(out, []);
  assert.match(lines.join(' '), /process table/);
});

test('no engine path means nothing to do', () => {
  assert.deepEqual(
    sweep('', {
      list: () => {
        throw new Error('should not be called');
      }
    }),
    []
  );
});
