// A player's picture, or the letter and colour that stand in for one. The colour comes from the
// name, so the same player looks the same everywhere without storing anything.

import { esc } from './dom.js';

export const hue=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))%360;return `hsl(${h} 38% 42%)`};
export function avatar(name,url,lg,side){const n=String(name||'?'),i=esc(n[0].toUpperCase()),c=(lg?' lg':'')+(side?' av-'+side:'');
 if(url&&(/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(url)||(/^https:\/\/([\w-]+\.)?chesscomfiles\.com\//.test(url))))return `<img class="av${c}" src="${esc(url)}" data-i="${i}" referrerpolicy="no-referrer" loading="lazy" alt="">`;
 return `<span class="av${c}">${i}</span>`}
document.addEventListener('error',e=>{const t=/** @type {HTMLImageElement} */ (e.target);if(t&&t.tagName==='IMG'&&t.classList.contains('av')){const s=document.createElement('span');s.className=t.className;s.textContent=t.dataset.i||'?';s.style.background=hue(t.dataset.i);t.replaceWith(s)}},true);
