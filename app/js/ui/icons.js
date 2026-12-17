// The page's SVG sprites, as markup fragments. The sprite sheet itself is in index.html.

import { esc } from './dom.js';

export const ic=(n,c='')=>`<svg class="i ${c}"><use href="#i-${n}"/></svg>`;
export const pcs=id=>`<svg class="fg" viewBox="0 0 50 50"><use href="#${id}"/></svg>`;
export const sanT=s=>`<bdi dir="ltr">${esc(s)}</bdi>`;
