/* global Chess */
// The board, drawn: the squares, the pieces, the last move, the targets, the check, the end badge,
// the arrows, the promotion picker, the evaluation bar and the two animations (a move played and a
// piece dropped where it cannot go). It is handed everything it draws, so it owns no game state of
// its own - the only state in here is the promotion picker's own key handler.

import { SET, AN } from '../state/store.js';
import { html, raw } from '../ui/dom.js';
import { CL, evTxt, clg } from '../domain/labels.js';
import { ic } from '../ui/icons.js';
import { fenGrid } from '../domain/fen.js';
import { wpf } from '../domain/judge.js';
import { arrowSvg, boardCoords, sqFromPt } from './geometry.js';

let ANR = null; // the annotations this board is showing, redrawn when a drag starts

/* ---------- board drawing ---------- */
export function endBadge(e,col){const d=e.w==='d',win=e.w===col,bg=d?'#8b8b8b':win?'#81b64c':'#e0463f';
 return `<u style="background:${bg}">${d?'=':win?ic('crown'):e.k==='mate'?'#':e.k==='time'?ic('clock'):ic('flag')}</u>`}
// Coordinates sit in the gutter outside the squares, in the same place and weight on
// every board, and they turn with the board when it is flipped.
/* The capture ring is drawn in the piece's own 50x50 space, not on the square. The sprite's glyphs are
   not centred in that box - the pawn sits 2.96 units low, the knight 2.45 left - so a ring measured
   from the square is off-centre against every piece by a different amount, which is what he saw as a
   piece falling out of its circle. These are the glyph boxes, read from the sprite itself; the ring
   takes the glyph's own centre and a radius that clears its widest side. */
const RING={P:[25,27.96,32.89],N:[22.55,25.28,38.24],B:[25,25.08,38.63],R:[25,26.66,35.48],Q:[25,24.7,39.4],K:[25,23.88,41.04]};
function ringMark(pc){const k=String(pc||'').slice(1).toUpperCase(),r=RING[k];if(!r)return '';
 return `<circle class="tcr" cx="${r[0]}" cy="${r[1]}" r="${(r[2]/2*1.1).toFixed(2)}"/>`}
export function drawBoard(el,o){
 const gr=o.grid||fenGrid(o.fen),fl=o.flip;let h='';
 for(let y=0;y<8;y++)for(let x=0;x<8;x++){
  const f=fl?7-x:x,rk=fl?y:7-y,n='abcdefgh'[f]+(rk+1),p=gr[n];let b='';
  if(o.end&&(n===o.end.ws||n===o.end.bs))b=endBadge(o.end,n===o.end.ws?'w':'b');
  else if(o.badge&&n===o.badge.sq)b=`<u style="background:${CL[o.badge.k].c}">${clg(o.badge.k)}</u>`;
  // The score of the move that landed here, on the square it landed on: the same figure the eval bar
  // shows, in the place the eye already is. It is drawn inside the square, so an edge square cannot
  // push it off the board, and it is the square's own child, so flipping moves it with the piece.
  else if(o.evb&&n===o.evb.sq)b=`<b class="evb">${o.evb.icon||''}${o.evb.text||''}</b>`;
  h+=`<div class="sq ${(f+rk)%2?'l':'d'}${o.lm&&(n===o.lm.from||n===o.lm.to)?' h':''}${o.tg&&o.tg.has(n)?(p?' tc':' t'):''}${n===o.sel?' s':''}${n===o.check?' ck':''}${o.an&&o.an.sq&&o.an.sq.has(n)?' an':''}" data-sq="${n}">${p?`<svg class="pc" viewBox="0 0 50 50"><use href="#${p}"/>${o.tg&&o.tg.has(n)?ringMark(p):''}</svg>`:''}${b}</div>`}
 el.className='bd '+(SET.board||'green');
 el.innerHTML=html`${raw(h+'<svg class="ov" viewBox="0 0 8 8">'+(o.arrow?arrowSvg(o.arrow,fl):'')+((o.an&&o.an.ar)?o.an.ar.map(a=>arrowSvg(a,fl,'#ffb43a')).join(''):'')+'</svg>')}`;
 boardCoords(el,fl)}
// The promotion picker: the four pieces stacked on the promotion file, board style.
// It owns its own Escape handler and closes itself if the board is clicked elsewhere.
let PROMO_KEY=null;
export function promoLayer(el,promo,fl,ex){
 if(!el)return;
 el.querySelectorAll('.promo').forEach(n=>n.remove());
 // One picker owns one Escape handler. Leaving an old handler behind would swallow the
 // global Escape after a couple of promotions, which is what stopped analysis cancelling.
 if(PROMO_KEY){document.removeEventListener('keydown',PROMO_KEY,true);PROMO_KEY=null}
 if(!promo)return;
 const f='abcdefgh'.indexOf(promo.to[0]),rk=+promo.to[1]-1,col=(fl?7-f:f),row=(fl?rk:7-rk);
 const box=document.createElement('div');box.className='promo';
 box.style.left=(col*12.5)+'%';
 if(row>=3)box.style.bottom='0';else box.style.top='0';
 box.innerHTML=html`${raw(promo.options.map(k=>`<button type="button" data-promo="${k}" title="${k.toUpperCase()}"><svg viewBox="0 0 50 50"><use href="#${promo.color}${k.toUpperCase()}"/></svg></button>`).join(''))}`;
 el.appendChild(box);
 const dropKey=()=>{if(PROMO_KEY){document.removeEventListener('keydown',PROMO_KEY,true);PROMO_KEY=null}};
 const close=()=>{ex.promo=null;dropKey();ex.render()};
 const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}};
 PROMO_KEY=key;document.addEventListener('keydown',key,true);
 box.addEventListener('pointerdown',e=>{
  const b=/** @type {HTMLElement} */ (e.target).closest('button[data-promo]');
  e.preventDefault();e.stopPropagation();
  if(!b)return;
  dropKey();
  ex.choosePromotion(b.dataset.promo)});
}
export function setEval(w,cp,fl){const eb=w.querySelector('.eb'),b=w.querySelector('.ebw'),t=w.querySelector('.ebt'),h=wpf(cp);
 // The fill is an empty block, so it grows on a transform instead of a height: the same rise, without
 // a layout pass for every frame of it. --h still carries the percentage for anything that reads it.
 b.style.transform='scaleY('+(h/100).toFixed(4)+')';b.style.setProperty('--h',h+'%');eb.classList.toggle('fl',fl);t.textContent=evTxt(cp);
 const gv=document.getElementById('ghev');if(gv&&w&&w.id==='bw1')gv.textContent=evTxt(cp);
 // The number is a caption for the whole bar, set in the header's whitespace above it. It used to
 // ride at the fill's boundary inside a 12px column, where it could not be drawn at all (the label
 // measured 0px wide), so the bar carried no figure and read as a scrollbar.
 if(t){t.style.top='';t.style.bottom=''}}
/* The same tokens the stylesheets spend, read from the document: a piece landing and a card lifting
   have to be the same length or the app moves at two speeds. */
const mTok=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export function animMove(el,from,to,fl){const d=el.querySelector(`.sq[data-sq="${to}"] .pc`);if(!d||!d.animate)return;
 // The slide is the liveliest thing in the app, so it obeys the same switch as everything else:
 // Full slides, Calm and Off put the piece down where it landed.
 const motion=document.documentElement.dataset.motion||'full';
 if(motion!=='full')return;
 const fx='abcdefgh'.indexOf(from[0])-'abcdefgh'.indexOf(to[0]),fy=(+to[1])-(+from[1]);
 // a short eased slide with a small lift, so the piece reads as picked up and set down
 // Motion blur: the piece smears while it travels and is sharp the instant it lands, so the
 // eye reads speed without the final position ever being soft. Small radius, short hold.
 const tx=(fl?-fx:fx)*100,ty=(fl?-fy:fy)*100;
 // The piece never grows past its square: at 1.06 the painted box was wider than the square on
 // every side, and a blurred copy of it was drawn over the squares next door (and cut off on the
 // board's edge). The slide alone reads as a picked-up piece.
 d.animate([{transform:`translate(${tx}%,${ty}%)`},
            {transform:`translate(${(tx*.42).toFixed(2)}%,${(ty*.42).toFixed(2)}%)`,offset:.34},
            {transform:'translate(0,0)',offset:.8},
            {transform:'none',offset:1}],{duration:parseFloat(mTok('--m-base'))||160,easing:mTok('--m-move')})}
export function boardStatus(fen){const g=new Chess(fen),o={check:null,end:null};
 if(g.in_checkmate())o.end={w:g.turn()==='w'?'b':'w',k:'mate'};
 else if(g.in_stalemate())o.end={w:'d',k:'stale'};
 else if(g.in_draw())o.end={w:'d',k:g.insufficient_material()?'insuf':g.in_threefold_repetition()?'rep':'fifty'};
 if(g.in_check()){const gr=fenGrid(fen);for(const s in gr)if(gr[s]===g.turn()+'K')o.check=s}
 return o}
/* drag & drop (mouse + touch) with click-to-move fallback */
let DR=null,PALDRAG=false;
/** The board editor's palette drag: the drawing code knows it is dragging, the editor asks. */
export const isPalDragging = () => PALDRAG;
export const setPalDragging = v => {
  PALDRAG = v;
};
/* The piece under the cursor is the size of the square it will land on. It was 1.18 of a square,
   so a dragged pawn was visibly wider than the board's own squares - the same overhang the slide
   had - and it sat 6% high on the cursor, which is not where the drop will put it. */
export function ghost(pid,size){const g=document.createElementNS('http://www.w3.org/2000/svg','svg');g.setAttribute('viewBox','0 0 50 50');g.setAttribute('class','ghost');g.style.width=g.style.height=size+'px';g.innerHTML=html`${raw(`<use href="#${pid}"/>`)}`;document.body.appendChild(g);return g}
/* a drop that isn't a legal move sends the piece back to its square instead of vanishing */
export function snapBack(g,el,sq,fl){if(!g||!g.parentNode)return;const r=el.getBoundingClientRect(),n=r.width/8,f='abcdefgh'.indexOf(sq[0]),rk=+sq[1]-1;
 // The ghost travels back on a transform, not on left/top: the same return, without a layout pass
 // for every frame of it. Its own centring transform is carried through the calc.
 const tx=r.left+(fl?7-f:f)*n+n/2,ty=r.top+(fl?rk:7-rk)*n+n/2;
 const cx=parseFloat(g.style.left)||0,cy=parseFloat(g.style.top)||0;
 g.style.transition=`transform ${mTok('--m-fast')} ${mTok('--m-move')},opacity ${mTok('--m-fast')} ${mTok('--m-fade')}`;
 g.style.transform=`translate(calc(-50% + ${tx-cx}px), calc(-50% + ${ty-cy}px))`;
 g.style.opacity='0';
 setTimeout(()=>g.remove(),(parseFloat(mTok('--m-fast'))||120)+40)}
export const hover=(el,t)=>{el.querySelectorAll('.sq.ho').forEach(x=>x.classList.remove('ho'));if(t){const q=el.querySelector(`.sq[data-sq="${t}"]`);if(q)q.classList.add('ho')}};
export function clearAN(){AN.ar=[];AN.sq=new Set()}
export function toggleANSq(q){if(AN.sq.has(q))AN.sq.delete(q);else AN.sq.add(q)}
export function toggleANArrow(a){AN.ar=AN.ar.includes(a)?AN.ar.filter(x=>x!==a):AN.ar.concat([a])}
// The board was pointer-only: a plain div with no tabindex, so nothing on it could be reached from
// the keyboard. attachDrag owns both inputs now - a pointer and a keyboard - so every board that
// already takes a mouse takes the keyboard too, with no second call site to forget.
export function attachKeys(el,h,label){
 if(!el||el._kb)return;
 el._kb=1;
 el.tabIndex=0;
 el.setAttribute('role','application');
 el.setAttribute('aria-label',label||'Board');
 let cur='';
 const paint=()=>{
  el.querySelectorAll('.sq.kb').forEach(n=>n.classList.remove('kb'));
  if(!cur)return;
  const q=el.querySelector(`.sq[data-sq="${cur}"]`);
  if(q)q.classList.add('kb');
  el.setAttribute('aria-label',(label||'Board')+' '+cur)};
 const move=(dx,dy)=>{
  const fl=!!(h.flip&&h.flip()),f=cur?'abcdefgh'.indexOf(cur[0]):3,rk=cur?+cur[1]-1:1;
  const nf=Math.max(0,Math.min(7,f+(fl?-dx:dx))),nr=Math.max(0,Math.min(7,rk+(fl?-dy:dy)));
  cur='abcdefgh'[nf]+(nr+1);paint()};
 el.addEventListener('focus',()=>{if(!cur)cur='e2';paint()});
 el.addEventListener('blur',()=>{cur='';paint()});
 el.addEventListener('keydown',e=>{
  if(e.key==='ArrowLeft'){e.preventDefault();move(-1,0);return}
  if(e.key==='ArrowRight'){e.preventDefault();move(1,0);return}
  if(e.key==='ArrowUp'){e.preventDefault();move(0,1);return}
  if(e.key==='ArrowDown'){e.preventDefault();move(0,-1);return}
  if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){
   e.preventDefault();
   if(cur&&h.click)h.click(cur);
   // The click redraws the board, so the cursor has to be put back on the new markup.
   setTimeout(paint,0)}});
}

export function attachDrag(el,h){
 el.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;const sq=sqFromPt(el,e.clientX,e.clientY,h.flip());if(!sq)return;
  DR={el,h,sq,pid:h.pieceAt(sq),x:e.clientX,y:e.clientY,moved:false,id:e.pointerId,g:null};try{el.setPointerCapture(e.pointerId)}catch(_){}});
 el.addEventListener('pointermove',e=>{if(!DR||DR.el!==el||e.pointerId!==DR.id)return;
  if(!DR.moved){if(!DR.pid||Math.hypot(e.clientX-DR.x,e.clientY-DR.y)<5)return;DR.moved=true;h.pick(DR.sq);DR.g=ghost(DR.pid,el.getBoundingClientRect().width/8);
   const pc=el.querySelector(`.sq[data-sq="${DR.sq}"] .pc`);if(pc)pc.style.opacity='.25'}
  DR.g.style.left=e.clientX+'px';DR.g.style.top=e.clientY+'px';hover(el,sqFromPt(el,e.clientX,e.clientY,h.flip()))});
 const end=e=>{if(!DR||DR.el!==el||e.pointerId!==DR.id)return;const d=DR;DR=null;hover(el,null);
  if(d.moved){const t=e.type==='pointercancel'?null:sqFromPt(el,e.clientX,e.clientY,h.flip());
   const ok=h.drop(d.sq,t)!==false;if(d.g){if(ok)d.g.remove();else snapBack(d.g,el,d.sq,h.flip())}}
  else{if(d.g)d.g.remove();if(e.type==='pointerup')h.click(d.sq)}};
 el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
 el.addEventListener('contextmenu',e=>e.preventDefault());
 attachKeys(el,h,h.kbLabel);
 el.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===2){const q=sqFromPt(el,e.clientX,e.clientY,h.flip());if(!q)return;e.preventDefault();ANR={el,q,x:e.clientX,y:e.clientY};try{el.setPointerCapture(e.pointerId)}catch(_){}}},true);
 el.addEventListener('pointerup',e=>{if(!ANR||ANR.el!==el)return;const from=ANR.q;ANR=null;
  const t=sqFromPt(el,e.clientX,e.clientY,h.flip());
  if(t&&t!==from){toggleANArrow(from+t)}
  else{const touched=AN.ar.some(a=>a.startsWith(from)||a.endsWith(from))||AN.sq.has(from);
   if(touched){AN.ar=AN.ar.filter(a=>!a.startsWith(from)&&!a.endsWith(from));AN.sq.delete(from)}
   else if(AN.ar.length||AN.sq.size){clearAN()}
   else{toggleANSq(from)}}
  if(h.ann)h.ann()},true)}
