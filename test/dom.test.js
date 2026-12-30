'use strict';
// The page builds its markup with template strings, and `html` is what makes that safe: every value
// it interpolates is escaped unless it is explicitly marked with raw(). This holds the two halves of
// that promise, and the one hole that was in it.
const test = require('node:test'), assert = require('node:assert');

test('html escapes what it interpolates, and raw is the only way markup gets through', async () => {
  const { html, raw, esc } = await import('../app/js/ui/dom.js');
  assert.equal(html`<b>${'<img onerror=1>'}</b>`, '<b>&lt;img onerror=1&gt;</b>', 'a value is escaped');
  assert.equal(html`<b>${raw('<i>x</i>')}</b>`, '<b><i>x</i></b>', 'raw() is markup on purpose');
  assert.equal(html`<b>${['a<b', raw('<i>c</i>')]}</b>`, '<b>a&lt;b<i>c</i></b>', 'and an array keeps both rules');
  assert.equal(esc("it's"), 'it&#39;s');
});

test('an object from JSON that carries __html is text, not markup', async () => {
  const { html } = await import('../app/js/ui/dom.js');
  // A game can be restored from a backup with any keys it likes. When raw() was marked with a
  // public property name, an object with __html in it was interpolated as markup and the escaping
  // was gone - the exact thing html() exists to prevent.
  const fromJson = JSON.parse('{"__html":"<img src=x onerror=alert(1)>"}');
  assert.equal(html`<b>${fromJson}</b>`, '<b>[object Object]</b>', 'an object is not markup');
  const asString = JSON.parse('{"__html":"<script>x</script>"}').__html;
  assert.equal(html`<b>${asString}</b>`, '<b>&lt;script&gt;x&lt;/script&gt;</b>', 'and neither is its value');
});
