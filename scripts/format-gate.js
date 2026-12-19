'use strict';
// F15: Prettier was configured and then ignored - many files failed it and CI never ran it, which is
// the worst of both: a tool nobody can trust and a config that lies about the house style. Enforcing
// it on the whole tree would rewrite lines nobody is touching, so it runs on the files this branch
// changes. New and touched code is formatted; the rest is left for when it is touched.
//
// The page is exempt on purpose: app/app.js, app/clui.js and the modules under app/js/ are the
// owner's, and running Prettier over app.js rewrites thousands of lines nobody is editing. That is a
// real gap - those files have no formatting gate at all - and it is written down rather than hidden.
//   node scripts/format-gate.js [base-ref]     default base: the merge-base with origin/main
const { execFileSync } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const git = args => execFileSync('git', args, { encoding: 'utf8', cwd: ROOT }).trim();

let base = process.argv[2];
if (!base) {
  try {
    base = git(['merge-base', 'HEAD', 'origin/main']);
  } catch (e) {
    console.log('format gate: no origin/main to compare against, nothing to check');
    process.exit(0);
  }
}

const changed = git(['diff', '--name-only', '--diff-filter=ACMR', base, 'HEAD'])
  .split('\n')
  .filter(f => /\.(js|mjs|json|md|yml|yaml)$/.test(f))
  .filter(f => !f.startsWith('app/vendor/') && !f.startsWith('engine/') && !f.includes('package-lock.json'))
  .filter(f => !f.startsWith('app/js/') && f !== 'app/app.js' && f !== 'app/clui.js')
  // normalize.js is exempt because the two gates disagree on it: Prettier expands its packed
  // statements one per line, which pushes mk from under the max-lines-per-function limit to 194
  // lines and costs the lint ratchet a warning for code nobody changed. Formatting it needs that
  // function split first, which is its own piece of work.
  .filter(f => f !== 'src/server/import/normalize.js');

if (!changed.length) {
  console.log('format gate: no changed files to check');
  process.exit(0);
}

try {
  execFileSync('npx', ['prettier', '--check', ...changed], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  console.log('format gate: ' + changed.length + ' changed file(s) are formatted');
} catch (e) {
  console.error(String(e.stdout || '') + String(e.stderr || ''));
  console.error('FORMAT GATE FAILED: the files above are changed by this branch and are not formatted.');
  process.exit(1);
}
