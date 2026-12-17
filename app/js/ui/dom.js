// The three helpers every renderer module needs. They are here rather than in app.js so that a
// module can use them without importing the whole page.

/** The first element matching a selector, or null. */
export const $ = s => document.querySelector(s);

/** Every element matching a selector, as an array. */
export const $$ = s => [...document.querySelectorAll(s)];

/** Text safe to put in HTML: the five characters that would otherwise become markup. */
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
