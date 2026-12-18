import { setOpeningBook } from '../app.js';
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
   try{
     var cv=document.querySelector('.fgCanvas'), col=document.querySelector('#v-game .gm>div:first-child');
     if(!cv||!col) return;
     var narrow=innerWidth<=1070, cr=cv.getBoundingClientRect();   // 861-1070 stacks too
     // Narrow: the canvas is content-sized, so the window is the only honest height limit. The
     // reserve covers the header, the graph strip and the dock, which sit under the board.
     var room=narrow?(innerHeight-320):(cr.height-220);  // player rows + dock + graph strip under the board
     if(cr.width<200||room<200||!col.clientWidth) return;            // mid-transition: wait for a real measurement
     var card=0;                     // the panel is its own grid column, not space inside this one
     var bw=Math.round(Math.max(200,Math.min(col.clientWidth-card,room)));
     col.style.setProperty('--bw',bw+'px');
     var gm=document.querySelector('#v-game .gm');
     if(gm) gm.style.removeProperty('grid-template-columns');
     // .bd fills .bwrap instead of being given its own square: the wrapper reserves the
     // coordinate gutter, so an inline square on the board would spill into it.
     ['bwrap','bw'].forEach(function(c){
       var e=document.querySelector('#v-game .'+c); if(!e)return;
       e.style.setProperty('width',bw+'px','important'); e.style.setProperty('height',bw+'px','important');
     });
     // The strip is the board's width, measured off the board itself: --bw does not carry the
     // coordinate gutter the board gets at narrow widths.
     var gsEl=document.querySelector('#v-game .gstrip'),bwEl=document.querySelector('#v-game .bw');
     if(gsEl&&bwEl&&bwEl.offsetWidth>0)gsEl.style.setProperty('width',bwEl.offsetWidth+'px','important');
     var bdEl=document.querySelector('#v-game .bd');
     if(bdEl){bdEl.style.setProperty('width','100%','important'); bdEl.style.setProperty('height','100%','important');}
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
   var id=(typeof P!=='undefined'&&P)?(P.id||''):'';
   var nm=(typeof P!=='undefined'&&P&&P.moves)?P.moves.length:0;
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
 setInterval(tick,400);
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
