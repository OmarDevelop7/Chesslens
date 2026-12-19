'use strict';
// F11: the notices have to describe what actually ships, and the licence texts have to travel with
// the installer. Both were wrong: the credits named fonts the app does not bundle, and the build
// config listed no licence file at all, so an installed build carried none.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('node:fs'),
  path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('the credits name the fonts the app actually bundles, and only those', () => {
  const files = fs.readdirSync(path.join(ROOT, 'app/fonts'));
  const families = new Set(files.map(f => f.split('-')[0]));
  assert.deepEqual([...families].sort(), ['inter', 'vazirmatn'], 'the bundled families');
  const notice = read('NOTICE.md'),
    readme = read('README.md');
  for (const fam of ['Inter', 'Vazirmatn']) {
    assert.match(notice, new RegExp(fam), fam + ' is credited in NOTICE.md');
    assert.match(readme, new RegExp(fam), fam + ' is credited in README.md');
  }
  // The two fonts the credits used to name are not in the package and must not be claimed.
  assert.doesNotMatch(notice, /Cairo|Press Start/, 'NOTICE.md names no font it does not ship');
  assert.doesNotMatch(readme, /Cairo|Press Start/, 'README.md names no font it does not ship');
});

test('the licence texts ship, and the build carries them', () => {
  const must = ['LICENSE', 'NOTICE.md', 'licenses/OFL-Inter.txt', 'licenses/OFL-Vazirmatn.txt', 'licenses/Stockfish-GPL-3.0.txt'];
  for (const f of must) assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' exists');
  assert.match(read('licenses/OFL-Inter.txt'), /SIL Open Font License, Version 1\.1/);
  assert.match(read('licenses/OFL-Vazirmatn.txt'), /SIL Open Font License, Version 1\.1/);
  assert.match(read('licenses/Stockfish-GPL-3.0.txt'), /GNU GENERAL PUBLIC LICENSE/);
  const build = require(path.join(ROOT, 'package.json')).build;
  for (const f of ['LICENSE', 'NOTICE.md', 'licenses/**']) {
    assert.ok(build.files.includes(f), 'build.files carries ' + f);
  }
  const extra = build.extraResources.map(r => r.to);
  assert.ok(extra.includes('licenses'), 'the licence folder is copied beside the resources');
  assert.ok(extra.includes('licenses/LICENSE'), 'the GPL text is copied out of the archive');
  assert.ok(extra.includes('licenses/NOTICE.md'), 'the notice is copied out of the archive');
});
