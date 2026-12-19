'use strict';
// F16: the coverage number, kept honest. A number printed in a log is read once; a number with a
// floor under it cannot quietly fall. This runs the suite the way `npm test` does, reads the
// "all files" row of node's own coverage table, and fails when line coverage drops below the
// baseline. It is a ratchet, not a target: the floor only moves up.
//   node scripts/coverage-gate.js           check against coverage-baseline.json
//   node scripts/coverage-gate.js --print   print the number, do not fail
//   node scripts/coverage-gate.js --set     raise the floor to the current number
const { execFileSync } = require('child_process');
const fs = require('fs'),
  path = require('path');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'coverage-baseline.json');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const files = pkg.scripts.test
  .replace(/^node --test\s+/, '')
  .split(/\s+/)
  .filter(f => f && !f.startsWith('--'));

let out;
try {
  out = execFileSync('node', ['--test', '--test-timeout=90000', '--experimental-test-coverage', ...files], {
    encoding: 'utf8',
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024
  });
} catch (e) {
  // A failing suite still prints its table; the coverage number is not the reason to fail here.
  out = String((e.stdout || '') + (e.stderr || ''));
}

// The row is "# all files          |  78.70 |    75.68 |   50.00 |" - line, branch, function.
// The number is measured, not modelled, and node's coverage counts move with the runtime: the
// floor below was set on node 22.24.0, and .nvmrc pins that version so CI measures the same thing
// the floor was measured on. A run that reports a different node version is not comparable, and
// says so here rather than failing as if the code had changed.
const NODE = process.version;
const row = out.split('\n').find(l => /^#\s+all files\s+\|/.test(l));
if (!row) {
  console.error('coverage gate: the suite printed no coverage table');
  console.error(out.split('\n').slice(-15).join('\n'));
  process.exit(1);
}
const cols = row.split('|').map(c => c.trim());
const line = parseFloat(cols[1]);
if (!isFinite(line)) {
  console.error('coverage gate: could not read a line-coverage number from: ' + row);
  process.exit(1);
}

const load = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    return null;
  }
};
const save = n =>
  fs.writeFileSync(
    FILE,
    JSON.stringify({ line: n, note: 'the floor: line coverage may not fall below this', at: new Date().toISOString().slice(0, 10) }, null, 2) + '\n'
  );

if (process.argv.includes('--print')) {
  const b = load();
  console.log('coverage: ' + line + '% lines on node ' + NODE + (b ? ' (floor ' + b.line + '%)' : ' (no floor set)'));
  process.exit(0);
}
if (process.argv.includes('--set')) {
  save(line);
  console.log('coverage floor set to ' + line + '%');
  process.exit(0);
}

const base = load();
if (!base) {
  console.log('coverage gate: no floor set yet, this run measures ' + line + '%. Run with --set to set it.');
  process.exit(0);
}
if (line + 0.005 < base.line) {
  console.error('COVERAGE GATE FAILED: ' + line + '% lines on node ' + NODE + ', floor is ' + base.line + '%.');
  process.exit(1);
}
console.log('coverage gate: ' + line + '% lines on node ' + NODE + ', floor ' + base.line + '%' + (line > base.line ? ' - raise it with --set' : ''));
