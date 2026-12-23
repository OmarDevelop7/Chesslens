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
// The key names the file, the code and the message - not the position. Keyed by position, every
// diagnostic below an inserted line read as new: adding three lines near the top of app.js reported
// forty errors that had been there for months, and a real one could hide in that noise.
const key = line => {
  const m = /^(.*?)\(\d+,\d+\): error (TS\d+): (.*)$/.exec(line);
  return m ? m[1] + ' ' + m[2] + ': ' + m[3].trim() : line.trim();
};
// Keys written before this change are "file(line,col) TSxxxx" and carry no message, so they match
// on the file and the code alone until the baseline is next written by --set.
const legacy = k => k.replace(/\(\d+,\d+\)/, '');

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
  const known = [...new Set(base.keys.map(legacy))];
  const isKnown = k => { for (const b of known) if (k === b || k.startsWith(b + ':') || k.startsWith(b + ' ')) return true; return false; };
  const fresh = lines.filter(l => !isKnown(key(l)));
  console.error('TYPECHECK GATE FAILED: ' + count + ' diagnostics, baseline is ' + base.diagnostics + '.');
  if (fresh.length) { console.error('New since the baseline:'); console.error(fresh.slice(0, 40).join('\n')); }
  else { console.error('The count rose but every diagnostic is one the baseline already had; a move changed a position.'); }
  process.exit(1);
}
console.log('typecheck gate: ' + count + ' diagnostics, baseline ' + base.diagnostics + (count < base.diagnostics ? ' — ' + (base.diagnostics - count) + ' fixed, run --set to lower the baseline' : ''));
