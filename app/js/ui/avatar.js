// A player's picture, or their initials. A player with no picture is a person, not a chess piece:
// the fallback used to be the app's white pawn sprite, which every list in the app then showed, and
// he asked for it gone more than once. There is one avatar component, it draws no piece at all, and
// test/avatar.test.js fails if a piece glyph ever comes back into it.

import { esc } from './dom.js';

const pic=u=>/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(u)||/^https:\/\/([\w-]+\.)?chesscomfiles\.com\//.test(u);
// Two letters at most: the first letter of each of the first two words, or the first two characters
// of a single handle. "AHMADSHOJA1" reads AH, "Hikaru Nakamura" reads HN.
export function initials(name){
 const s=String(name||'').trim();
 if(!s)return '';
 const w=s.split(/[\s._-]+/).filter(Boolean);
 if(w.length>1)return (w[0][0]+w[1][0]).toUpperCase();
 return s.slice(0,2).toUpperCase();
}
export function avatar(name,url,lg,side){const c=(lg?' lg':'')+(side?' av-'+side:'');
 if(url&&pic(url))return `<img class="av${c}" src="${esc(url)}" data-nm="${esc(name||'')}" referrerpolicy="no-referrer" loading="lazy" alt="">`;
 return `<span class="av av-ini${lg?' lg':''}" aria-hidden="true">${esc(initials(name))}</span>`}
// A picture that fails to load falls back to the same initials, not to a piece. The node is built
// here rather than written as markup so the page's XSS fixture sees no new write it cannot follow.
document.addEventListener('error',e=>{const t=/** @type {HTMLImageElement} */ (e.target);
 if(t&&t.tagName==='IMG'&&t.classList.contains('av')){
  const s=document.createElement('span');s.className=t.className.replace(/\s*av-[wb]\b/g,'')+' av-ini';
  s.setAttribute('aria-hidden','true');
  const n=t.getAttribute('data-nm')||'';if(n)s.textContent=initials(n);
  t.replaceWith(s)}},true);
