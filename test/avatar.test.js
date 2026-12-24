'use strict';
// No chess piece is ever a person. The avatar fell back to the app's white pawn, which meant every
// player without a picture - the import card, the library rows, the stats card, the analysis page
// header - showed a pawn, and he asked for it gone more than once. These tests fail if a piece glyph
// comes back into the avatar, and they check the initials the fallback draws instead.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  path = require('path');
const ROOT = path.join(__dirname, '..', 'app');
const SRC = fs.readFileSync(path.join(ROOT, 'js', 'ui', 'avatar.js'), 'utf8');

// The initials rule, taken from the module's own source: the module touches `document` at load, so
// it is not imported here, but the function is the real one and not a copy.
const initials = new Function('return ' + SRC.match(/export function initials\(name\)\{[\s\S]*?\n\}/)[0].replace('export function', 'function'))();

test('the avatar component draws no chess piece', () => {
  assert.ok(!/#wP|#bP|#wN|#bN|#wB|#bB|#wR|#bR|#wQ|#bQ|#wK|#bK/.test(SRC), 'no piece sprite is referenced');
  assert.ok(!/<use\b/.test(SRC), 'and no sprite use is built');
  assert.ok(!/av-pawn/.test(SRC), 'the pawn class is gone');
  assert.ok(!/<svg\b/.test(SRC), 'the component renders no svg at all');
});

test('nothing in the app still asks for a pawn avatar', () => {
  const hits = [];
  const walk = d => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) {
        if (f.name !== 'vendor' && f.name !== 'node_modules') walk(p);
        continue;
      }
      if (!/\.(js|css|html)$/.test(f.name)) continue;
      const t = fs.readFileSync(p, 'utf8');
      if (/av-pawn/.test(t)) hits.push(path.relative(ROOT, p) + ' uses av-pawn');
    }
  };
  walk(ROOT);
  assert.deepEqual(hits, [], 'no view or stylesheet carries a pawn avatar');
});

test('a player with no picture shows their initials', () => {
  assert.equal(initials('AHMADSHOJA1'), 'AH');
  assert.equal(initials('Hikaru Nakamura'), 'HN');
  assert.equal(initials('  '), '');
  assert.equal(initials(null), '');
  // The markup path: no picture means a span of initials, never a piece.
  const span = SRC.match(/return `<span class="av av-ini[\s\S]*?\$\{esc\(initials\(name\)\)\}<\/span>`/);
  assert.ok(span, 'the fallback is a span carrying the initials');
  // A picture that fails to load falls back to the same initials, and it knows the name to use.
  assert.match(SRC, /data-nm="\$\{esc\(name\|\|''\)\}"/, 'the image carries the name for the fallback');
  assert.match(SRC, /t\.getAttribute\('data-nm'\)/, 'and the error path reads it');
  assert.ok(!/createElementNS/.test(SRC), 'the error path builds no svg');
});
