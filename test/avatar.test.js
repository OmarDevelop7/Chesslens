'use strict';
// The default avatar is the app's white pawn, and the bug was its geometry: the window onto the
// sprite was narrower and shorter than the piece's own ink, so overflow:hidden cut the head and the
// base off, and its centre sat below the ink's centre, so the piece hung low and right. He asked for
// a centred, unclipped pawn, not for a different fallback. These tests fail if the window stops
// covering the ink, if the piece is pushed low again, or if the box shrinks back inside the circle.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  path = require('path');
const ROOT = path.join(__dirname, '..', 'app');
const SRC = fs.readFileSync(path.join(ROOT, 'js', 'ui', 'avatar.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'css', 'base.css'), 'utf8');

// Measured in the running app from svg.getBBox() on the sprite: the piece's ink in the 50x50 box.
const INK = { x: 12.1, y: 11.5, w: 25.8, h: 32.9 };
const vb = (SRC.match(/const PAWN_VB='([^']+)'/) || [])[1];
const box = vb && vb.split(/\s+/).map(Number);

test('the window onto the sprite covers the whole piece, with air on every side', () => {
  assert.ok(box && box.length === 4 && box.every(n => typeof n === 'number' && isFinite(n)), 'PAWN_VB is four numbers');
  const [x, y, w, h] = box;
  const gap = { left: INK.x - x, right: x + w - (INK.x + INK.w), top: INK.y - y, bottom: y + h - (INK.y + INK.h) };
  for (const [side, g] of Object.entries(gap)) {
    assert.ok(g >= 2, side + ' gap is ' + g.toFixed(1) + ', needs at least 2 units of air');
  }
});

test('the piece sits centred, and a touch high rather than low', () => {
  const [x, y, w, h] = box;
  const inkCx = INK.x + INK.w / 2, inkCy = INK.y + INK.h / 2;
  const boxCx = x + w / 2, boxCy = y + h / 2;
  assert.ok(Math.abs(inkCx - boxCx) < 0.5, 'horizontally centred');
  // A pawn's mass is its base, so measuring centred reads low; the ink is raised on purpose.
  assert.ok(inkCy < boxCy, 'the ink centre is above the box centre');
  assert.ok(boxCy - inkCy < 1.5, 'but only just, not floating at the top');
});

test('the box fills the circle without touching its edge', () => {
  const m = CSS.match(/\.av>svg\{width:(\d+)%;height:(\d+)%\}/);
  assert.ok(m, 'the avatar svg has one size rule');
  const pct = Number(m[1]);
  assert.ok(pct >= 70 && pct <= 85, 'the svg is ' + pct + '% of the circle');
});

test('the fallback is still the pawn, and a failed photo still falls back to it', () => {
  assert.match(SRC, /av av-pawn/, 'the default avatar is the pawn');
  assert.match(SRC, /svg\.setAttribute\('viewBox',PAWN_VB\)/, 'the node path uses the same window as the string path');
  assert.ok(!/av-ini/.test(SRC), 'the initials are not the default');
});
