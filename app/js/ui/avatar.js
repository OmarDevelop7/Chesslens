// A player's picture, or the white pawn that stands in for one. The pawn is the app's own piece,
// the same sprite the board draws, so a player with no picture still looks like part of a chess app.

import { esc } from './dom.js';

// The piece's ink inside the 50x50 sprite is 25.8 x 32.9, sitting at 12.1..37.9 and 11.5..44.4 - the
// old box was a 24-unit square at 13,15.85, so it was narrower and shorter than the piece itself and
// its own overflow:hidden cut the head and the base off. That is the crop he kept seeing, and the
// viewBox centre was 0.15 below the ink centre, which is the offset. The window below is the ink's own
// box with air on every side, its centre raised a little because a pawn's mass is its base: the piece
// reads centred rather than measuring centred. The use keeps its 50x50 so the symbol still maps one to
// one and the drawing is unchanged; only the window onto it moved.
const PAWN_VB='8.9 9.1 32.2 38.6';
const PAWN=`<svg viewBox="${PAWN_VB}" aria-hidden="true"><use href="#wP" width="50" height="50"/></svg>`;
const pic=u=>/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(u)||/^https:\/\/([\w-]+\.)?chesscomfiles\.com\//.test(u);
/** The pawn on its own, for a slot that is not a circle of its own: the flag column of a row. */
export const pawnMark = (px = 14) => `<svg viewBox="${PAWN_VB}" width="${px}" height="${px}" aria-hidden="true"><use href="#wP" width="50" height="50"/></svg>`;
export function avatar(name,url,lg,side){const c=(lg?' lg':'')+(side?' av-'+side:'');
 if(url&&pic(url))return `<img class="av${c}" src="${esc(url)}" referrerpolicy="no-referrer" loading="lazy" alt="">`;
 // The pawn keeps the neutral circle: a side-coloured one (av-w) is near-white and would hide it.
 return `<span class="av av-pawn${lg?' lg':''}">${PAWN}</span>`}
// The fallback builds the same svg as a node instead of a string: the page's XSS fixture only lets
// markup through the html helper, and a constant that never changes is still a write it cannot see.
const SVG='http://www.w3.org/2000/svg';
const pawnNode=()=>{const svg=document.createElementNS(SVG,'svg'),use=document.createElementNS(SVG,'use');
 svg.setAttribute('viewBox',PAWN_VB);svg.setAttribute('aria-hidden','true');
 use.setAttribute('href','#wP');use.setAttribute('width','50');use.setAttribute('height','50');
 svg.append(use);return svg};
document.addEventListener('error',e=>{const t=/** @type {HTMLImageElement} */ (e.target);if(t&&t.tagName==='IMG'&&t.classList.contains('av')){const s=document.createElement('span');s.className=t.className.replace(/\s*av-[wb]\b/g,'')+' av-pawn';s.append(pawnNode());t.replaceWith(s)}},true);
