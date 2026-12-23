// A player's picture, or the white pawn that stands in for one. The pawn is the app's own piece,
// the same sprite the board draws, so a player with no picture still looks like part of a chess app.

import { esc } from './dom.js';

// The sprite's box is 50x50, but the white body of the piece is only 16.7 x 21.5 of that (its faint
// highlight strokes reach wider still), so a box at a share of the circle drew the piece at under
// half the circle and at 24px it read as a full stop. The viewBox below is a square around the white
// body - centre 25.0, 27.85, side 24 with air under the base - so the box is the piece, and the piece is
// centred by construction rather than by eye. The use keeps its own 50x50 so the symbol still maps
// one to one and the drawing is unchanged; only the window onto it moved.
const PAWN='<svg viewBox="13 15.85 24 24" aria-hidden="true"><use href="#wP" width="50" height="50"/></svg>';
const pic=u=>/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(u)||/^https:\/\/([\w-]+\.)?chesscomfiles\.com\//.test(u);
export function avatar(name,url,lg,side){const c=(lg?' lg':'')+(side?' av-'+side:'');
 if(url&&pic(url))return `<img class="av${c}" src="${esc(url)}" referrerpolicy="no-referrer" loading="lazy" alt="">`;
 // The pawn keeps the neutral circle: a side-coloured one (av-w) is near-white and would hide it.
 return `<span class="av av-pawn${lg?' lg':''}">${PAWN}</span>`}
// The fallback builds the same svg as a node instead of a string: the page's XSS fixture only lets
// markup through the html helper, and a constant that never changes is still a write it cannot see.
const SVG='http://www.w3.org/2000/svg';
const pawnNode=()=>{const svg=document.createElementNS(SVG,'svg'),use=document.createElementNS(SVG,'use');
 svg.setAttribute('viewBox','13 15.85 24 24');svg.setAttribute('aria-hidden','true');
 use.setAttribute('href','#wP');use.setAttribute('width','50');use.setAttribute('height','50');
 svg.append(use);return svg};
document.addEventListener('error',e=>{const t=/** @type {HTMLImageElement} */ (e.target);if(t&&t.tagName==='IMG'&&t.classList.contains('av')){const s=document.createElement('span');s.className=t.className.replace(/\s*av-[wb]\b/g,'')+' av-pawn';s.append(pawnNode());t.replaceWith(s)}},true);
