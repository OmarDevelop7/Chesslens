// The desktop window's own chrome: the title-bar buttons, the maximised state, and the double-click
// that Linux does not turn into a maximise by itself. It does nothing in a browser tab, where the
// preload bridge is absent. The panel fade is here too: it is the same kind of wiring, driven by
// scrolling and by the view being shown rather than by the app's state.

import { $, html } from './dom.js';
import { L } from '../i18n/index.js';

(function(){const cl=window.cl;if(!cl)return;
 document.documentElement.classList.add('desktop');document.documentElement.classList.add(cl.platform==='darwin'?'mac':'win');
 const paint=v=>{document.documentElement.classList.toggle('max',!!v);
  const b=$('#wmax');if(b){b.innerHTML=html`<svg class="i"><use href="#i-win-${v?'restore':'max'}"/></svg>`;b.title=v?L('استرجاع','Restore'):L('تكبير','Maximize')}};
 $('#wmin').addEventListener('click',()=>cl.min());
 $('#wmax').addEventListener('click',()=>cl.max());
 $('#wclose').addEventListener('click',()=>cl.close());
 cl.onState(paint);
 // Windows and macOS turn a double-click on a drag region into maximize themselves; Linux does not.
 if(cl.platform==='linux')$('#appbar .tb').addEventListener('dblclick',e=>{if(e.target.closest('button,input,select,a,#me'))return;cl.max()});
})();


/* toggle the panel's bottom fade: shown only while the visible panel can scroll further */
(function(){var ps0=document.getElementById('p-sum');if(!ps0)return;var card=ps0.closest('.card');if(!card)return;card.classList.add('pcard');
  var vis=function(){return [].slice.call(card.querySelectorAll('[id^="p-"]')).filter(function(e){return e.offsetParent!==null})[0]};
  var upd=function(){var el=vis();if(!el)return;card.classList.toggle('more',el.scrollHeight-el.clientHeight-el.scrollTop>2)};
  var soon=function(){[0,120,400,900].forEach(function(t){setTimeout(upd,t)})};
  card.addEventListener('scroll',upd,true);
  new MutationObserver(soon).observe(card,{childList:true,subtree:true});
  var sec=document.getElementById('v-game')||document.getElementById('v-board');
  if(sec)new MutationObserver(soon).observe(sec,{attributes:true,attributeFilter:['hidden','class']});
  window.addEventListener('resize',upd);
  soon();})();
