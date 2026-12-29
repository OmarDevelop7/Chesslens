import { setOpeningBook } from '../app.js';
// The open game, read from the store rather than guessed at: this file is a module, so `typeof P`
// was always 'undefined' here and the signature could not tell one game from another.
import { P } from './state/store.js';
import { CLUI, FG } from '../clui.js';

(function(){
 var lastSig=null, busy=false;
 function clMerge(){
   try{
     var right=document.querySelector('.fgRight'), mv=document.querySelector('#p-mv');
     if(!right||!mv) return;
     if(mv.parentElement!==right) right.appendChild(mv);
     var pop=document.querySelector('.fgPop'); if(pop) pop.hidden=true;
   }catch(e){}
 }
 function sizeBoard(){
   // F14: the board is sized in CSS now (game.css gives --bw as a clamp over the viewport), so this
   // only puts the column back to the top-left after a screen change. Nothing here writes a size.
   try{
     var col=document.querySelector('#v-game .gm>div:first-child');
     if(!col) return;
     col.style.justifyContent='flex-start'; col.style.alignItems='flex-start';
   }catch(e){}
 }
 CLUI.fit=sizeBoard;
 function run(){ if(busy)return; busy=true; try{ FG('B'); }catch(e){} clMerge(); busy=false; sizeBoard(); }
 function sig(){
   var view='', v=document.querySelector('#v-game');
   if(v&&!v.hasAttribute('hidden')) view='game';
   else { var b=document.querySelector('#v-board'); if(b&&!b.hasAttribute('hidden')) view='board'; else view='other'; }
   var p=document.querySelector('#p-mv');
   var id=P?(P.id||''):'';
   var nm=P&&P.moves?P.moves.length:0;
   return [view,p?p.childElementCount:0,id,nm,innerWidth<=860?1:0,document.documentElement.dataset.theme||'',document.documentElement.lang||''].join('|');
 }
 function tick(){
     var s=sig();
   if(s!==lastSig){ lastSig=s; run(); }
   sizeBoard();
   try{ CLUI.status&&CLUI.status(); }catch(e){}
 }
 // 400 ms is a safety net, not the mechanism: the observers below catch a changed view, a changed
 // move list, a resized canvas and a resized window, and this timer only covers what they cannot
 // see. Measured before changing it: polling at 1500 ms instead moved idle CPU from 1.4% to 1.3% of
 // one core, which is noise, so the timer is not what the app costs while it sits there. Left alone.
 var pend=null, soon=function(){ clearTimeout(pend); pend=setTimeout(tick,120); };
 try{ new MutationObserver(soon).observe(document.getElementById('v-game')||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']}); }catch(e){}
 try{ new MutationObserver(soon).observe(document.getElementById('p-mv')||document.body,{childList:true}); }catch(e){}
 try{ if(window.ResizeObserver){ var ro=new ResizeObserver(function(){ sizeBoard(); }); var cvr=document.querySelector('.fgCanvas'); if(cvr) ro.observe(cvr); } }catch(e){}
 tick();
 var rt=null; window.addEventListener('resize',function(){ clearTimeout(rt); rt=setTimeout(tick,150); });

 // The opening book is 350 KB of data and the first paint does not need it, so it is fetched once
 // the page is up. Until it arrives the game view draws exactly as it does with no book: the
 // opening line is simply absent. When it lands, the header that carries it is redrawn and nothing
 // else re-renders. A failed fetch leaves the app as it is, with no error on screen.
 function loadBook(){
  if(!window.fetch) return;
  fetch('/data/openings.json').then(function(r){ return r&&r.ok?r.json():null; }).then(function(book){
   if(!book) return;
   try{ setOpeningBook(book); }catch(e){}
  }).catch(function(){});
 }
 if(window.requestAnimationFrame) requestAnimationFrame(function(){ setTimeout(loadBook,0); });
 else setTimeout(loadBook,0);
})();
