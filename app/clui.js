// The page's two scripts talk through one small namespace instead of a scattering of __ globals.
import { L, CNTn, DB, P, cur } from './app.js';
import { html } from './js/ui/dom.js';

export const CLUI={};
export function FG(V){
  var MONO='ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace';
  /* The skin stylesheet that used to live here (and was injected on every render) is gone:
   app/css/* paints the app. */
  document.body.classList.remove('fgA','fgB'); document.body.classList.add('fg'+V);
  var $=function(s,r){return (r||document).querySelector(s)};
  function el(t,c,p){var e=document.createElement(t); if(c)e.className=c; if(p)p.appendChild(e); return e}

  var vg=$('#v-game'), gm=$('#v-game .gm'), gh=$('#gh'), nav=$('#nav'), hd=$('#hd'), hdin=$('#hd .in');
  var ctl0=document.querySelector('#ctl');
  if(ctl0){if(!CLUI.ctl0)CLUI.ctl0=[].slice.call(ctl0.children);else ctl0.replaceChildren.apply(ctl0,CLUI.ctl0);}
  var tabs=$('#tabs'), psum=$('#p-sum'), pmv=$('#p-mv'), ctl=$('#ctl');
  // Held once on CLUI: after the first rebuild these two live inside the column this function
  // throws away, and a querySelector cannot find a node that is already detached.
  if(!CLUI.panels)CLUI.panels={mis:$('#p-mis'),tl:$('#p-tl')};
  var pmis=CLUI.panels.mis||$('#p-mis'), ptl=CLUI.panels.tl||$('#p-tl');
  CLUI.panels.mis=pmis;CLUI.panels.tl=ptl;
  var brand=$('#hd .brand');
  // clear previous scaffolding
  ['.fgRail','.fgLeft','.fgCanvas','.fgRight','.fgPop','.fgfile','#fgmv','.fgs','#nav','.fgNav'].forEach(function(s){document.querySelectorAll(s).forEach(function(e){e.remove()})});
  var cc=document.querySelector('#ctl');if(cc)[...cc.children].forEach(function(e){if(!e.dataset.a&&e.id!=='anclr')e.remove()});

  var rail=el('div','fgRail'), left=el('div','fgLeft'), canvas=el('div','fgCanvas'), right=el('div','fgRight');
  var narrow=innerWidth<=860;
  var head=function(pop){var h=el('div','fgLh',pop||null);var i=document.createElementNS('http://www.w3.org/2000/svg','svg');i.setAttribute('class','i');var u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#i-list-checks');i.appendChild(u);h.appendChild(i);var t=el('span','t',h);var c=el('span','cnt',h);c.textContent=pmv.querySelectorAll('.r').length;return h};
  var body=el('div','fgLb');
  var div=function(){return el('span','fgs')};
  // group separators inside the palette: after the clear button, after the four transport keys, after flip
  function groups(){
    var s=$('#ctl [data-a="s"]'), f=$('#ctl [data-a="f"]');
    if(s&&s.previousElementSibling&&!s.previousElementSibling.classList.contains('fgs'))s.parentNode.insertBefore(div(),s);
    if(f&&f.nextElementSibling&&!f.nextElementSibling.classList.contains('fgs'))f.parentNode.insertBefore(div(),f.nextElementSibling);
  }

  // The 4.0 game screen (design/html/Game*.html) builds its own layout in app/game.css, so the
  // frame leaves its nodes where they are.
  var gv4=!!document.querySelector('#v-game .gvbody');
  if(gv4){}else{
    vg.appendChild(canvas); vg.appendChild(right);
    var pop=el('div','fgPop'); pop.appendChild(head(pop)); var pb=el('div','fgLb',pop); pb.appendChild(pmv);
    canvas.appendChild(gm); canvas.appendChild(ctl);
    if(narrow) vg.appendChild(pop); else canvas.appendChild(pop);
    right.appendChild(tabs); right.appendChild(psum);
    if(pmis)right.appendChild(pmis); if(ptl)right.appendChild(ptl);
    var nv=el('div','fgNav');
    if(hdin&&brand)hdin.insertBefore(nv,brand.nextSibling); else canvas.insertBefore(nv,canvas.firstChild);
    if(nav)nv.appendChild(nav);
    var mb=el('button','fgmb',nv); mb.id='fgmb'; mb.setAttribute('aria-label','Moves');
    mb.innerHTML=html`<svg class="i"><use href="#i-list-checks"/></svg>`;
    mb.addEventListener('click',function(){pop.hidden=!pop.hidden});
    // At the minimum width the header has one row and no room left for the player plates and
    // the result, so the game header stays in the game column above the board instead of being
    // squeezed to nothing inside the header.
    if(narrow||!hdin) canvas.insertBefore(gh,canvas.firstChild); else hdin.insertBefore(gh,nv.nextSibling);
    groups();
  }

  /* the app sizes the board from a 404px panel that no longer exists to its right: report the
     canvas width instead, so the board gets the room it actually has. Only this one element is
     overridden; patching Element.prototype for the whole page was a debugging leftover. */
  var gmEl=document.querySelector('#v-game .gm');
  if(gmEl&&!gmEl.dataset.wide){gmEl.dataset.wide='1';var orig=gmEl.getBoundingClientRect;
    gmEl.getBoundingClientRect=function(){var r=orig.call(this);return new DOMRect(r.x,r.y,r.width+432,r.height)}}
  // his own mark, the one he uploaded: the detailed knight, not the flat one
  // srcset picks its candidate at load, so a window dragged from a 1x to a 2x display keeps
  // the 1x file and upscales it. Re-assign the srcset when the resolution changes.
  try{
    var repick=function(){['.appbrand img','.brand img','#v-home .hero img'].forEach(function(q){var im=document.querySelector(q);if(!im)return;var ss=im.getAttribute('srcset');if(!ss)return;im.removeAttribute('srcset');im.setAttribute('srcset',ss)})};
    [1,2,3].forEach(function(d){var mq=window.matchMedia('(resolution: '+d+'dppx)');if(mq.addEventListener)mq.addEventListener('change',repick);else if(mq.addListener)mq.addListener(repick)});
  }catch(e){}
  function decoRecent(){
    var cards=document.querySelectorAll('#recent .rc');
    for(var i=0;i<cards.length;i++){
      var c=cards[i], m=c.querySelector('.m'); if(!m||m.dataset.done)continue;
      var parts=(m.textContent||'').split(' \u00b7 ');
      var isRes=function(t){return /^(\d+[-\u2013]\d+|1\/2)/.test((t||'').trim())};
      var date=parts[0]||'', res=parts[1]||'', open=parts.slice(2).join(' \u00b7 ');
      if(parts.length===2&&isRes(parts[0])){date='';res=parts[0];open=parts[1]||'';}
      m.textContent=open; m.dataset.done='1';
      var box=document.createElement('span'); box.className='m2';
      var d=document.createElement('span'); d.className='d'; d.textContent=date;
      var r=document.createElement('span'); r.className='r'; r.textContent=res;
      box.appendChild(d); box.appendChild(r); c.appendChild(box);
    }
  }
  // renderRecent calls this after it draws. It used to be a wrapper installed on window.renderRecent,
  // which only worked while the page script's functions were window properties.
  CLUI.decoRecent=decoRecent;
  setTimeout(decoRecent,60);
  // This used to walk every leaf label on five screens and strip its uppercase and its tracking,
  // which was written for the pixel face and was still undoing the deliberate tracking of the
  // credit and of the Library's section headings. Type is the stylesheet's to set now.
  function tidy(){try{
    var r=document.querySelector('#recent');if(r)r.style.gridTemplateColumns='repeat(3,minmax(0,1fr))';
    if(CLUI.fit)CLUI.fit();
  }catch(e){}}
  setTimeout(tidy,80);
  var sz=el('span','fgsz',canvas);
  CLUI.status=function(){try{var b=document.querySelector('#bd1').getBoundingClientRect();var ar=document.documentElement.lang==='ar';
    var extra='';
    try{if(typeof P!=='undefined'&&P&&P.moves){var n=P.moves.length,c=(typeof cur!=='undefined')?cur:0;
      extra=ar?(c===0?'\u0627\u0644\u0628\u062f\u0627\u064a\u0629 \u00b7 \u062f\u0648\u0631 \u0627\u0644\u0623\u0628\u064a\u0636':(' \u00b7 \u0627\u0644\u0646\u0642\u0644\u0629 '+c+' \u0645\u0646 '+n+' \u00b7 '+(c>=n?'\u0627\u0646\u062a\u0647\u062a':'\u062f\u0648\u0631 '+(c%2?'\u0627\u0644\u0623\u0633\u0648\u062f':'\u0627\u0644\u0623\u0628\u064a\u0636'))))
            :(c===0?'start \u00b7 white to move':(' \u00b7 move '+c+' of '+n+' \u00b7 '+(c>=n?'final position':(c%2?'black to move':'white to move'))));}}catch(e){}
    sz.textContent=extra.replace(/^ \u00b7 /,'')}catch(e){}};
  setTimeout(CLUI.status,200);
  if(CLUI.fitBoard)try{CLUI.fitBoard()}catch(e){}
  return V;
}
