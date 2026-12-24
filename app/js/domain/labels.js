// The vocabulary of a judgement: what each verdict is called, the colour and the mark it carries, and
// the two pieces of arithmetic that go with them (the ink that stays readable on each colour, and an
// evaluation said as a number). Pure - no DOM, no state - so the board, the panel and the graph can
// all read the same words for the same verdict.

import { SET } from '../state/store.js';
import { ic } from '../ui/icons.js';

export const CL={brilliant:{n:['عبقرية','Brilliant'],c:'#1baca6',t:'!!'},great:{n:['رائعة','Great'],c:'#5c8bb0',t:'!'},book:{n:['كتاب','Book'],c:'#a88865',i:'mk-book'},best:{n:['الأفضل','Best'],c:'#81b64c',i:'star'},excellent:{n:['ممتازة','Excellent'],c:'#81b64c',i:'thumbs-up'},good:{n:['جيدة','Good'],c:'#95b776',i:'check'},inacc:{n:['غير دقيقة','Inaccuracy'],c:'#e2b714',t:'?!'},mistake:{n:['خطأ','Mistake'],c:'#e58f2a',t:'?'},miss:{n:['نقلة أضاعت فرصة','Miss'],c:'#ca3431',t:'X'},blunder:{n:['خطأ فادح','Blunder'],c:'#ca3431',t:'??'},
 // Not a tenth verdict: the mark a move carries when the analysis could not judge it at all.
 // It is not in ORDER, so the tally never counts it, and it draws in the muted ink.
 none:{n:['بلا تقييم','Not rated'],c:'#8b8f96',t:'–'}};
export const cln=k=>CL[k].n[SET.lang==='ar'?0:1];
// A row's chevron points the way the page reads. The markup carried a literal '\u2039' in both
// languages, so English showed a back-arrow on every row and Arabic showed a forward one.
// The chevron is drawn by the stylesheet from the document's own direction, not baked in here:
// a row rendered while the page was in one language kept that language's arrow after the page
// switched, so the home rows pointed right on an Arabic page while Settings pointed left.
export const ORDER=['brilliant','great','book','best','excellent','good','inacc','mistake','miss','blunder'];
// The mark is a coloured disc with the verdict's own glyph. White ink on the lighter verdict
// colours (teal, blue, yellow) measured 2.4 to 3.3:1 - the mark read as a bullet, not a verdict -
// so the ink is chosen per colour: dark on every verdict light enough to carry it, white only on
// the blunder red, which is too dark for it.
const lumOf=h=>{const v=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.03928?c/12.92:Math.pow((c+.055)/1.055,2.4));return .2126*v[0]+.7152*v[1]+.0722*v[2]};
export const inkOf=k=>lumOf(CL[k].c)>0.2?'#04200E':'#FFFFFF';
export const clg=k=>CL[k].i?ic(CL[k].i):CL[k].t;
// The mark is the 3D sprite inlined in index.html (11 symbols, gradient-based). miss and blunder are
// two different colours there; they used to share one red and be told apart by the glyph alone.
// width/height are attributes as well as CSS so the row cannot reflow once the sprite resolves.
export const bdg=(k,n=18)=>`<svg class="bdg" width="${n}" height="${n}" viewBox="0 0 64 64" role="img" aria-label="${cln(k)}"><use href="#mb-${k}"/></svg>`;
// A tenth of a pawn is the smallest thing worth printing, so the sign is taken from the rounded
// figure and not from the raw centipawns: -3cp used to print "−0.0", a zero with a sign on it.
export const evTxt=c=>{if(Math.abs(c)>=9000)return (c>0?'+':'−')+'M'+(1e4-Math.abs(c));const v=Math.round(c/10)/10;return (v>0?'+':v<0?'−':'+')+Math.abs(v).toFixed(1)};
