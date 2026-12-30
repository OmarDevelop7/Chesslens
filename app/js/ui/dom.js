// The three helpers every renderer module needs. They are here rather than in app.js so that a
// module can use them without importing the whole page.

/** The first element matching a selector, or null. */
export const $ = s => document.querySelector(s);

/** Every element matching a selector, as an array. */
export const $$ = s => [...document.querySelectorAll(s)];

/**
 * F13: HTML with every interpolation escaped unless it is explicitly marked.
 *
 * The page builds its markup with template strings, and safety depended on every author remembering
 * `esc()` at every hole. This inverts that: `html` escapes each value it interpolates, so forgetting
 * is safe and being unsafe takes a deliberate `raw()`.
 *
 *   html`<div class="tl">${game.w}</div>`             // escaped
 *   html`<div class="tl">${raw(trustedMarkup)}</div>` // deliberately not
 *
 * `raw()` is the only way markup gets through, and it is greppable on purpose.
 */
// The marker is a symbol, not a property name. With `'__html' in v`, any object that happened to
// carry that key - a game restored from a backup, a header field, anything that came in as JSON -
// was interpolated as markup without passing through esc(). A symbol cannot arrive in JSON at all.
const RAW = Symbol('raw');
export const raw = s => ({ [RAW]: String(s == null ? '' : s) });

const asHtml = v => {
  if (v && typeof v === 'object' && RAW in v) return v[RAW];
  if (Array.isArray(v)) return v.map(asHtml).join('');   // an array of html`` fragments or of raw()
  return esc(v);
};

export const html = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? asHtml(values[i]) : ''), '');

/** Text safe to put in HTML: the five characters that would otherwise become markup. */
// Markup that the helper already built, turned into nodes so it can be appended a piece at a time
// instead of re-parsing the whole element. Same escaping rules as everything else in this file.
export const nodes = s => document.createRange().createContextualFragment(String(s == null ? '' : s));

export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
