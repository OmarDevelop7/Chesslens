// The page's SVG sprites, as markup fragments. The sprite sheet itself is in index.html.

import { esc } from './dom.js';

export const ic = (n, c = '') => `<svg class="i ${c}"><use href="#i-${n}"/></svg>`;
export const pcs = id => `<svg class="fg" viewBox="0 0 50 50"><use href="#${id}"/></svg>`;
export const sanT = s => `<bdi dir="ltr">${esc(s)}</bdi>`;

// The row chevron. The design draws it in CSS on the row itself, so there is no glyph to return; the
// call sites keep their slot so the markup reads the same as the rows that will grow one.
export const chev = () => '';
