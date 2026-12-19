'use strict';
// The lint ratchet, the same shape as the typecheck gate: the count that was there when the gate was
// armed is the ceiling, and it only comes down. Without this, "867 warnings" was a number in a
// report that nothing enforced, and it drifted to 884 before anyone noticed.
//   node scripts/lint-gate.js            check against the baseline
//   node scripts/lint-gate.js --print    print the current count, do not fail
//   node scripts/lint-gate.js --set      lower the baseline to the current count
const { execFileSync } = require('child_process');
const fs = require('fs'),
  path = require('path');

const FILE = path.join(__dirname, '..', 'lint-baseline.json');
const ROOT = path.join(__dirname, '..');

let out = '';
try {
  out = execFileSync('npx', ['eslint', '.', '-f', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  out = String(e.stdout || ''); // eslint exits non-zero whenever it reports anything
}
let rows = [];
try {
  rows = JSON.parse(out || '[]');
} catch (e) {
  rows = [];
}
const messages = rows.flatMap(f =>
  f.messages.map(m => ({
    file: path.relative(ROOT, f.filePath),
    line: m.line,
    rule: m.ruleId || 'fatal'
  }))
);
const count = messages.length;
// A warning is identified by where it is and which rule it breaks, not by its text: the message
// changes with the rule's wording, the position does not.
const key = m => m.file + ':' + m.line + ' ' + m.rule;

const load = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    return { warnings: Number.POSITIVE_INFINITY, keys: [] };
  }
};

if (process.argv.includes('--print')) {
  const b = load();
  console.log('lint: ' + count + ' warnings (baseline ' + b.warnings + ')');
  process.exit(0);
}
if (process.argv.includes('--set')) {
  fs.writeFileSync(
    FILE,
    JSON.stringify(
      {
        warnings: count,
        note: 'the gate fails above this count; lower it as the count falls',
        keys: messages.map(key).sort()
      },
      null,
      2
    ) + '\n'
  );
  console.log('lint baseline set to ' + count);
  process.exit(0);
}

const base = load();
if (count > base.warnings) {
  const known = new Set(base.keys);
  const fresh = messages.filter(m => !known.has(key(m)));
  console.error('LINT GATE FAILED: ' + count + ' warnings, baseline is ' + base.warnings + '.');
  if (fresh.length)
    console.error(
      'New since the baseline:\n' +
        fresh
          .slice(0, 40)
          .map(m => m.file + ':' + m.line + '  ' + m.rule)
          .join('\n')
    );
  else console.error('The count rose but every warning is one the baseline already had; a move changed a position.');
  process.exit(1);
}
console.log(
  'lint gate: ' +
    count +
    ' warnings, baseline ' +
    base.warnings +
    (count < base.warnings ? ' — ' + (base.warnings - count) + ' fixed, run --set to lower the baseline' : '')
);
