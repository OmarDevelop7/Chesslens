'use strict';
// The sweep that kills an engine whose parent died. The process table is the one thing a test cannot
// arrange, so the rules are a pure function of a list of processes and are tested as one.
const test = require('node:test'),
  assert = require('node:assert');
const path = require('path');
const { pickOrphans, leftBehind } = require('../src/main/engine-sweep.js');

const exe = path.join(__dirname, '..', 'engine', 'stockfish');

test('a process whose parent is gone is left behind, and a live one is not', () => {
  const procs = [
    { pid: 100, ppid: 1, exe },
    { pid: 101, ppid: 0, exe },
    { pid: 102, ppid: 999, exe },
    { pid: 103, ppid: 100, exe }
  ];
  const gone = leftBehind(procs);
  assert.deepEqual([...gone].sort(), [100, 101, 102]);
});

test('this process is never a candidate, whatever its parent says', () => {
  const procs = [{ pid: process.pid, ppid: 1, exe }];
  assert.equal(leftBehind(procs).size, 0);
});

test('a child of a swept process is not swept in the same pass', () => {
  const procs = [
    { pid: 200, ppid: 1, exe },
    { pid: 201, ppid: 200, exe }
  ];
  assert.deepEqual(pickOrphans(procs, exe), [200]);
});

test('only this build s engine is swept', () => {
  const other = path.join(__dirname, '..', 'engine', 'something-else');
  const procs = [
    { pid: 300, ppid: 1, exe },
    { pid: 301, ppid: 1, exe: other },
    { pid: 302, ppid: 1, exe: null }
  ];
  assert.deepEqual(pickOrphans(procs, exe), [300]);
});

test('the same file by another path counts as the same engine', () => {
  const roundabout = path.join(__dirname, '..', 'engine', '.', 'stockfish');
  const procs = [{ pid: 400, ppid: 1, exe: roundabout }];
  assert.deepEqual(pickOrphans(procs, exe), [400]);
});

test('an empty table sweeps nothing', () => {
  assert.deepEqual(pickOrphans([], exe), []);
  assert.equal(leftBehind([]).size, 0);
});
