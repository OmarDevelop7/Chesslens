'use strict';
// F13: the page builds its markup from strings, and safety used to depend on every author remembering
// `esc()` at every hole. This fixture tests the escaping helper with the payloads an attacker would
// actually send, and then scans the page's sources for the ways a value can reach the DOM without
// passing through it.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  path = require('path');

const APP = path.join(__dirname, '..', 'app');
const HOSTILE = [
  '<img src=x onerror="alert(1)">',
  '"><script>alert(1)</script>',
  "' onmouseover='alert(1)",
  '<svg/onload=alert(1)>',
  'javascript:alert(1)',
  '\u202eRTL override\u202c',
  '</div></div><iframe src=//evil>'
];

const load = () => import('file://' + path.join(APP, 'js', 'ui', 'dom.js'));

test('the html helper escapes every interpolation, with no way to forget', async () => {
  const { html, esc } = await load();
  for (const payload of HOSTILE) {
    const out = html`<div class="tl">${payload}</div>`;
    assert.ok(!out.includes('<img') && !out.includes('<script') && !out.includes('<svg/') && !out.includes('<iframe'), 'markup survived: ' + out);
    assert.ok(out.includes(esc(payload)), 'and the payload is there, escaped: ' + out);
  }
  const attr = html`<div title="${'"><img src=x onerror=alert(1)>'}"></div>`;
  assert.ok(!attr.includes('<img'), 'an attribute cannot be broken out of: ' + attr);
});

test('raw() is the only way through, and it is explicit', async () => {
  const { html, raw } = await load();
  assert.equal(html`<b>${raw('<i>x</i>')}</b>`, '<b><i>x</i></b>', 'raw passes markup on purpose');
  assert.equal(html`<b>${'<i>x</i>'}</b>`, '<b>&lt;i&gt;x&lt;/i&gt;</b>', 'a plain string does not');
  assert.equal(html`${['<a>', '<b>']}`, '&lt;a&gt;&lt;b&gt;', 'a list of values cannot smuggle markup either');
  assert.equal(html`${[raw('<a>'), raw('<b>')]}`, '<a><b>', 'and a list of raw() fragments still works');
  assert.equal(html`${null}${undefined}${0}${false}`, '0false', 'non-strings are stringified, not dropped into markup');
});

test('nothing in the page reaches the DOM through a sink the helper cannot see', () => {
  const files = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'vendor' && e.name !== 'engine') walk(p);
      } else if (e.name.endsWith('.js')) files.push(p);
    }
  };
  walk(APP);

  const sinks = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const rel = path.relative(APP, f).split(path.sep).join('/');
    assert.ok(!/insertAdjacentHTML/.test(src), rel + ' uses insertAdjacentHTML');
    assert.ok(!/document\.write/.test(src), rel + ' uses document.write');
    // A write that goes through the helper is the point; only the ones that do not are counted.
    // A write through the helper is the point; clearing an element is not a sink. The rest are
    // counted, and the count is the extraction's TODO: it can only go down.
    const writes = src.match(/\.innerHTML\s*=\s*[^;\n]*/g) || [];
    const count = writes.filter(m => !/=\s*html`/.test(m) && !/=\s*(''|"")/.test(m)).length;
    if (count) sinks.push({ file: rel, count });
  }

  const known = { 'app.js': 30 };
  for (const s of sinks) {
    assert.ok(s.file in known, 'a new file writes innerHTML directly: ' + s.file);
    assert.ok(s.count <= known[s.file], s.file + ' gained an innerHTML write: ' + s.count + ' > ' + known[s.file]);
  }
});
