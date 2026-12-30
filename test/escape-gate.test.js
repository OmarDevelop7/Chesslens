'use strict';
// The escaping gate is only worth having if it fails when it should. This holds both directions on a
// tree of its own: a planted violation has to fail the gate, and the shapes the app already uses -
// esc(), html``, a number, an index into numbers - have to pass it.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');

const GATE = path.join(__dirname, '..', 'scripts', 'escape-gate.js');

function tree(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-esc-'));
  for (const [name, body] of Object.entries(files)) {
    const p = path.join(d, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return d;
}

function run(dir) {
  try {
    const out = execFileSync('node', [GATE], { encoding: 'utf8', env: { ...process.env, CL_ESCAPE_ROOT: dir } });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') };
  }
}

test('a value interpolated into markup without escaping fails the gate', () => {
  const d = tree({ 'a.js': 'export const f = (e, el) => { el.innerHTML = `<b>${e.w}</b>`; };\n' });
  const r = run(d);
  assert.equal(r.code, 1, 'the gate exits 1');
  assert.match(r.out, /\$\{e\.w\}/, 'and names the interpolation: ' + r.out);
});

test('a value inserted through insertAdjacentHTML is judged too', () => {
  const d = tree({ 'a.js': "el.insertAdjacentHTML('beforeend', `<i>${g.open}</i>`);\n" });
  assert.equal(run(d).code, 1);
});

test('the shapes the app already uses pass', () => {
  const d = tree({
    'a.js': [
      'el.innerHTML = `<b>${esc(e.w)}</b>`;',
      'el.innerHTML = html`<b>${e.w}</b>`;',
      'el.innerHTML = `<i data-i="${i + 1}">${n}</i>`;',
      'el.innerHTML = `<circle cx="${pts[0]}"/>`;',
      'el.innerHTML = `<span>${Ls.length}</span>`;',
      'el.textContent = e.w;',
      ''
    ].join('\n')
  });
  const r = run(d);
  assert.equal(r.code, 0, 'nothing to report: ' + r.out);
  assert.match(r.out, /escape gate: \d+ data-shaped/, 'and it says what it read');
});
