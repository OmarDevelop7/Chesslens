'use strict';
// The typecheck gate. tsc already fails on a syntax error; what it cannot do on its own is fail on
// the type errors this codebase already has, because there are hundreds of them and a gate that is
// red from the day it is written gets switched off. So the gate holds a number instead: the count
// that was there when the gate was armed. More than that fails the build; fewer is fine and the
// number comes down as the remaining ones are fixed.
// The baseline also keeps the key of every diagnostic it counted (file, position, code), so a
// failure can name the ones that are new rather than printing the oldest forty.
//   node scripts/typecheck-gate.js            check against the baseline
//   node scripts/typecheck-gate.js --print    print the current count, do not fail
//   node scripts/typecheck-gate.js --set      lower the baseline to the current count
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');

const FILE = path.join(__dirname, '..', 'typecheck-baseline.json');
const key = line => line.replace(/: error (TS\d+):.*$/, ' $1').trim();

let out = '';
try {
  out = execFileSync('npx', ['tsc', '--noEmit'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  out = String((e.stdout || '') + (e.stderr || ''));
}
const lines = out.split('\n').filter(l => /error TS\d+/.test(l));
const count = lines.length;

const load = () => {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); }
  catch (e) { return { diagnostics: Number.POSITIVE_INFINITY, keys: [] }; }
};
const save = n => fs.writeFileSync(FILE, JSON.stringify({
  diagnostics: n,
  note: 'the gate fails above this count; lower it as the count falls',
  keys: lines.map(key).sort(),
}, null, 2) + '\n');

if (process.argv.includes('--print')) { const b = load(); console.log('typecheck: ' + count + ' diagnostics (baseline ' + b.diagnostics + ')'); process.exit(0); }
if (process.argv.includes('--set')) { save(count); console.log('typecheck baseline set to ' + count); process.exit(0); }

const base = load();
if (count > base.diagnostics) {
  const known = new Set(base.keys);
  const fresh = lines.filter(l => !known.has(key(l)));
  console.error('TYPECHECK GATE FAILED: ' + count + ' diagnostics, baseline is ' + base.diagnostics + '.');
  if (fresh.length) { console.error('New since the baseline:'); console.error(fresh.slice(0, 40).join('\n')); }
  else { console.error('The count rose but every diagnostic is one the baseline already had; a move changed a position.'); }
  process.exit(1);
}
console.log('typecheck gate: ' + count + ' diagnostics, baseline ' + base.diagnostics + (count < base.diagnostics ? ' — ' + (base.diagnostics - count) + ' fixed, run --set to lower the baseline' : ''));
