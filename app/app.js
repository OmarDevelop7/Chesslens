'use strict';
const MODE='app',TOKEN=(document.querySelector('meta[name=cl-token]')||{}).content||'',VERSION=(document.querySelector('meta[name=cl-version]')||{}).content||'';
var AN={ar:[],sq:new Set()},ANR=null;   // board annotations: arrows and square highlights   // MODE: app (desktop) | site (self-hosted) | web (claude.ai artifact)
const CAN_IMPORT=MODE!=='web';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const desc=e=>(e&&(e.message||e.type)||String(e))+(e&&e.filename?' ('+String(e.filename).split('/').pop()+':'+e.lineno+')':'');
/* ---------- state ---------- */
const sysLang=()=>/^ar\b/i.test(String((navigator.languages&&navigator.languages[0])||navigator.language||''))?'ar':'en';   // first run follows the system language; a saved choice always wins
let SET={lang:sysLang(),theme:'light',board:'green',snd:true,vol:.7,di:1,me:{c:'',l:''},prof:null,recent:{},acct:{}};
const DB={games:[]};
let P,EV,R,cur=0,flip=false,vr=null,LN=null,POOL=[],KIND='',busy=false,DEPTH=16,ERRS=[],CF=null,MS='both',TAB='sum',IG=[],ISITE='c',VIEW='home',RT=null,OLDAN=false,VOLT=0;
// Analysis results are cached by position so re-opening a game is instant, but the cache is
// keyed by fen+depth+movetime and nothing ever removed an entry: a long session walked the
// memory up for as long as it ran. Oldest-first eviction keeps the recent games hot.
const CACHE=new Map(),CACHE_MAX=8000,VAL={p:1,n:3,b:3,r:5,q:9};
const cacheSet=(k,v)=>{if(CACHE.size>=CACHE_MAX){const old=CACHE.keys().next().value;CACHE.delete(old)}CACHE.set(k,v);return v};
/* ---------- move judgement and accuracy ----------
   Grounded in Lichess's published method rather than invented thresholds:
   win% from a Stockfish score is 50 + 50 * (2/(1+e^(-0.00368208*cp)) - 1)
   (lichess.org/page/accuracy), a move's accuracy is
   103.1668 * e^(-0.04354415 * winPercentDrop) - 3.16692 + 1 clamped to 0..100
   (lila AccuracyPercent.scala), and a game's accuracy is the mean of the
   volatility-weighted mean and the harmonic mean (lila gameAccuracy).
   A judgement is only made when the drop exceeds 5 / 10 / 15 win% points,
   which is lila's 0.1 / 0.2 / 0.3 in its -1..1 winning-chance scale. */
/* The judgement maths (win%, accuracy, loss, the nine verdicts, game accuracy) lives in
   analysis.js, loaded before this script: it is pure arithmetic, and keeping it in a file of its
   own is what lets test/analysis.test.js check it against known values. */
const L=(a,e)=>SET.lang==='ar'?a:e;
// Arabic counts a noun four ways and agrees the adjective with it: one, two, three to ten, then
// eleven and up. One template with the number dropped in reads as broken Arabic at three of the
// four, so every counted string names all four forms.
const CNTn=(n,one,two,few,many)=>n===1?one:n===2?two:(n>=3&&n<=10)?few.replace('#',n):many.replace('#',n);
const GAMES=n=>L(CNTn(n,'لعبة واحدة','لعبتين','# ألعاب','# لعبة'),n+' game'+(n===1?'':'s'));
/* ---------- i18n (static texts) ---------- */
const D={nav_an:['تحليل','Analyze'],nav_bd:['الرقعة','Board'],nav_lib:['المكتبة','Library'],nav_st:['إحصائيات','Stats'],nav_set:['الإعدادات','Settings'],
h_title:['حلّل ألعابك بمحرك Stockfish','Analyze your games with Stockfish'],h_sub:['استورد ألعابك أو الصق PGN لترى أخطاءك وأفضل حركة في كل موقف.','Import your games or paste a PGN to see your mistakes and the best move in every position.'],
imp_t:['استيراد ألعاب','Import games'],imp_hint:['احصل على ألعابك العامة من الموقع. يُحفظ اسم المستخدم.','Fetches your public games. The username is remembered.'],imp_ph:['اسم المستخدم','Username'],imp_go:['احصل على ألعابي','Fetch games'],
pgn_t:['الصق PGN','Paste PGN'],pgn_ph:['الصق PGN هنا…','Paste your PGN here…'],pgn_up:['رفع ملف','Upload file'],go:['حلّل اللعبة','Analyze game'],
recent:['آخر تحليلاتك','Recent analyses'],tab_sum:['ملخص','Summary'],tab_mv:['الحركات','Moves'],tab_mis:['الأخطاء','Mistakes'],tab_tl:['أدوات','Tools'],
t_first:['البداية','Start'],t_prev:['السابق','Previous'],t_next:['التالي','Next'],t_last:['النهاية','End'],t_flip:['اقلب الرقعة','Flip board'],t_snd:['الصوت','Sound'],lib_srch:['ابحث بالاسم أو الافتتاحية…','Search by name or opening…'],pgn_hint:['الصق لعبة واحدة، أو ملف PGN يحتوي على عدة ألعاب (من Chess.com أو Lichess) ثم اختر منها.','Paste one game, or a whole PGN file with many games (Chess.com / Lichess) and pick one.'],stop:['إلغاء','Cancel'],w_min:['تصغير','Minimize'],w_max:['تكبير','Maximize'],w_close:['إغلاق','Close']};
const applyLang=()=>{const ar=SET.lang==='ar';document.documentElement.lang=SET.lang;document.documentElement.dir=ar?'rtl':'ltr';
 $$('[data-l]').forEach(e=>e.textContent=D[e.dataset.l][ar?0:1]);$$('[data-lp]').forEach(e=>e.placeholder=D[e.dataset.lp][ar?0:1]);$$('[data-lt]').forEach(e=>e.title=D[e.dataset.lt][ar?0:1]);
 document.querySelectorAll('#lang [data-lang]').forEach(b=>b.classList.toggle('on',b.dataset.lang===SET.lang));$('#pgn').dir=$('#pgn').value?'ltr':document.documentElement.dir;fillDepth();renderRecent();if(IG.length)renderGames();else renderImportHint();if(P&&R)renderGameAll();renderView()};
/* ---------- icons / pieces ---------- */
const ic=(n,c='')=>`<svg class="i ${c}"><use href="#i-${n}"/></svg>`;
const pcs=id=>`<svg class="fg" viewBox="0 0 50 50"><use href="#${id}"/></svg>`;
function fig(san,col,num){let s,m=/^([KQRBN])(.*)$/.exec(san);
 if(m)s=pcs(col+m[1])+esc(m[2]);else if(/^O-O/.test(san))s=pcs(col+'K')+esc(san);else s=pcs(col+'P')+esc(san);
 return `<span class="san">${num?esc(num)+' ':''}${s.replace(/=([QRBN])/g,(_,p)=>'='+pcs(col+p))}</span>`}
const pnum=i=>Math.ceil((i+1)/2)+(P.moves[i].color==='w'?'.':'…');
// The nine verdicts, in both languages. Feminine because the noun the reader supplies is
// نقلة; the wording follows what Arabic chess review products already use.
const CL={brilliant:{n:['رائعة','Brilliant'],c:'#1baca6',t:'!!'},great:{n:['عظيمة','Great'],c:'#5c8bb0',t:'!'},book:{n:['من الكتاب','Book'],c:'#a88865',i:'book-open'},best:{n:['الأفضل','Best'],c:'#81b64c',i:'star'},excellent:{n:['ممتازة','Excellent'],c:'#81b64c',i:'thumbs-up'},good:{n:['جيدة','Good'],c:'#95b776',i:'check'},inacc:{n:['عدم دقة','Inaccuracy'],c:'#e2b714',t:'?!'},mistake:{n:['خطأ','Mistake'],c:'#e58f2a',t:'?'},blunder:{n:['خطأ فادح','Blunder'],c:'#ca3431',t:'??'}};
const cln=k=>CL[k].n[SET.lang==='ar'?0:1];
const ORDER=['brilliant','great','book','best','excellent','good','inacc','mistake','blunder'];
const clg=k=>CL[k].i?ic(CL[k].i):CL[k].t,bdg=k=>`<span class="bdg" style="background:${CL[k].c}">${clg(k)}</span>`;
const evTxt=c=>Math.abs(c)>=9000?(c>0?'+':'−')+'M'+(1e4-Math.abs(c)):(c>=0?'+':'−')+(Math.abs(c)/100).toFixed(1);
function toast(s){const e=$('#toast');e.textContent=s;e.className='on';clearTimeout(toast.t);toast.t=setTimeout(()=>e.className='',2000)}
const hue=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))%360;return `hsl(${h} 38% 42%)`};
function avatar(name,url,lg,side){const n=String(name||'?'),i=esc(n[0].toUpperCase()),c=(lg?' lg':'')+(side?' av-'+side:'');
 if(url&&(/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(url)||(MODE!=='web'&&/^https:\/\/([\w-]+\.)?chesscomfiles\.com\//.test(url))))return `<img class="av${c}" src="${esc(url)}" data-i="${i}" referrerpolicy="no-referrer" loading="lazy" alt="">`;
 return `<span class="av${c}">${i}</span>`}
document.addEventListener('error',e=>{const t=e.target;if(t&&t.tagName==='IMG'&&t.classList.contains('av')){const s=document.createElement('span');s.className=t.className;s.textContent=t.dataset.i||'?';s.style.background=hue(t.dataset.i);t.replaceWith(s)}},true);
/* ---------- storage ---------- */
async function api(p,o={}){const r=await fetch(p,{...o,headers:{'content-type':'application/json','x-cl-token':TOKEN,...(o.headers||{})}});if(!r.ok){
 // keep the server's own explanation: a bare "api 503" tells the user nothing
 let c='',m='';try{const j=await r.json();c=j.error||'';m=j.message||''}catch(_){}
 const e=new Error(m||('api '+r.status));e.code=c;e.status=r.status;throw e}return r.json()}
const ls={g(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch(e){return d}},s(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
window.addEventListener('unhandledrejection',e=>{const r=e.reason;if(r&&r.code==='aborted')e.preventDefault()});
const store={
 async load(){if(MODE==='app'){try{const j=await api('/api/store');DB.games=j.games||[];Object.assign(SET,j.settings||{});DB.notice=j.notice||null;DB.writable=j.writable!==false}catch(e){ERRS.push('store: '+desc(e))}}
  else{DB.games=ls.g('cl_games',[]);Object.assign(SET,ls.g('cl_set',{}))}},
 async put(e){const before=DB.games;DB.games=[e,...DB.games.filter(x=>x.id!==e.id)];
  if(MODE==='app'){try{await api('/api/game',{method:'PUT',body:JSON.stringify(e)})}catch(x){DB.games=before;toast(L('تعذّر الحفظ','Could not save'));throw x}}else ls.s('cl_games',DB.games)},
 async putMany(list){const seen=new Set();list=list.filter(g=>!seen.has(g.id)&&(seen.add(g.id),true));const ids=seen;DB.games=[...list,...DB.games.filter(x=>!ids.has(x.id))];
  if(MODE==='app'){try{await api('/api/games',{method:'PUT',body:JSON.stringify(list)})}catch(x){throw x}}else ls.s('cl_games',DB.games);return list.length},
 async del(id){if(MODE==='app'){try{await api('/api/game?id='+encodeURIComponent(id),{method:'DELETE'})}catch(e){toast(L('تعذّر الحذف','Could not delete'));throw e}}DB.games=DB.games.filter(x=>x.id!==id);if(MODE!=='app')ls.s('cl_games',DB.games)},
 async set(){if(MODE==='app'){try{await api('/api/settings',{method:'PUT',body:JSON.stringify(SET)})}catch(e){toast(L('تعذّر حفظ الإعدادات','Could not save settings'));throw e}}else ls.s('cl_set',SET)},
 async wipe(){const before=DB.games;if(MODE==='app'){try{await api('/api/wipe',{method:'POST',body:'{}'})}catch(e){toast(L('تعذّر المسح','Could not delete'));throw e}}DB.games=[];if(MODE!=='app')ls.s('cl_games',[])},
 async exportAll(){if(MODE==='app'){const j=await api('/api/export');return {games:Array.isArray(j.games)?j.games:[],skipped:j.skipped||0}}return {games:DB.games,skipped:0}}};
/* ---------- engine ---------- */
const PRE="var __b=atob(__W),__u=new Uint8Array(__b.length);for(let i=0;i<__b.length;i++)__u[i]=__b.charCodeAt(i);globalThis.fetch=()=>Promise.resolve(new Response(__u,{status:200,headers:{'content-type':'application/wasm'}}));\n";
/* The two Stockfish builds used to sit inline in this page as text blocks: 4MB the browser parsed
 on every start, for an engine that is only needed when the bundled one cannot start. They are
 files now, fetched the first time the fallback is actually used. */
const SFT={};
async function sfText(name){if(!SFT[name]){const r=await fetch('/engine/'+name);if(!r.ok)throw new Error('engine file '+name);SFT[name]=await r.text()}return SFT[name]}
async function mkURL(kind){
 if(kind==='wasm'){const w=await sfText('sf19-wasm.b64'),j=await sfText('sf19.js');return URL.createObjectURL(new Blob(["var __W='"+w.trim()+"';"+PRE+j],{type:'text/javascript'}))}
 return URL.createObjectURL(new Blob([await sfText('sf10.js')],{type:'text/javascript'}))}
function spawn(url){return new Promise((ok,no)=>{
 const w=new Worker(url);let fin=false,to,sec=0;
 const end=(f,v)=>{if(fin)return;fin=true;clearInterval(to);w.onerror=null;f(v)};
 to=setInterval(()=>{if(!document.hidden&&++sec>=30){w.terminate();end(no,new Error('timeout'))}},1000);
 w.onerror=e=>{w.terminate();end(no,e)};
 const wait=s=>new Promise(r=>{const h=e=>{if(typeof e.data==='string'&&e.data.includes(s)){w.removeEventListener('message',h);r()}};w.addEventListener('message',h)});
 (async()=>{w.postMessage('uci');await wait('uciok');w.postMessage('setoption name MultiPV value 2');w.postMessage('setoption name Hash value 16');w.postMessage('isready');await wait('readyok');end(ok,w)})().catch(e=>end(no,e))})}
async function initInline(){
 const n=Math.min(4,Math.max(1,(navigator.hardwareConcurrency||2)-1));
 for(const kind of ['wasm','asm']){
  try{const url=await mkURL(kind),k=kind==='asm'?Math.min(n,2):n;POOL=await Promise.all(Array.from({length:k},()=>spawn(url)));KIND=kind;ENGT=kind==='wasm'?`Stockfish 19 Lite ×${k}`:'Stockfish 10';return}
  catch(e){ERRS.push(kind+': '+desc(e));POOL.forEach(w=>w.terminate&&w.terminate());POOL=[]}}
 throw new Error('engine')}
let ENGT='',ABORT=null;const WPEND=new Set();
// How much searching this machine can pay for. The classification pass sizes its
// per-position budget and its whole-stage cap from this, so a laptop with several
// cores gets a real search and a weak machine still finishes.
let CORES=1,JUDGE_D=0,SECURE=false;
const vBudget=()=>Math.max(800,Math.min(4000,600*CORES));
const vCap=()=>Math.max(15000,Math.min(90000,20000*CORES));
const CANC=()=>Object.assign(new Error('cancelled'),{code:'aborted'});
// What the engine is, shown next to the depth control: name, threads, hash. When the native
// engine cannot start the app says so out loud instead of quietly switching to the slower
// in-page engine and letting the analysis feel broken.
function setEngineNote(text,warn){
 if(!$('#engnote')){const n=document.createElement('div');n.id='engnote';const dp=$('#dp');if(dp&&dp.parentNode)dp.insertAdjacentElement('afterend',n)}
 const el=$('#engnote');if(!el)return;el.textContent=text||'';el.hidden=!text;
 el.style.cssText='font-size:12px;margin:4px 0 0;line-height:1.45;'+(warn?'color:#e0463f':'color:var(--mute)');
 // A dead engine is not the user's fault and it is fixable: offer the retry rather than
 // leaving them with a sentence telling them the app is slower than it should be.
 if(warn&&text){const b=document.createElement('button');b.className='btn sm';b.dataset.act='retryeng';b.style.marginInlineStart='8px';b.textContent=L('حاول مرة أخرى','Try again');el.appendChild(b)}}
async function initPool(){
 if(MODE==='app'){try{const j=await api('/api/info');if(!j.name)throw new Error((j&&j.message)||'the engine is not running');
  POOL=Array.from({length:Math.max(1,Math.min(8,j.pool||1))},()=>({native:true}));KIND='native';SECURE=!!j.secure;
  const th=n=>n+(n===1?' thread':' threads');
  CORES=Math.max(1,j.cores||j.threads||1);
  ENGT=(j.pool>1?`${j.name} · ${j.pool}×${th(j.threads)} · ${j.hash}MB`:`${j.name} · ${th(j.threads)} · ${j.hash}MB`);
  setEngineNote(ENGT,false);return}catch(e){ERRS.push('native: '+desc(e));
   setEngineNote(L('تعذّر تشغيل محرك سطح المكتب ('+desc(e)+')، لذا سنستخدم محرك المتصفح الأبطأ.','The desktop engine could not start ('+desc(e)+'), so the slower in-page engine is being used.'),true)}}
 await initInline()}
let EP=null;const ensureEngine=()=>POOL.length?Promise.resolve():(EP=EP||initPool().finally(()=>EP=null));
function an(w,fen,d,mt,only){
 const key=fen+'|'+d+'|'+(mt||0)+(only?'|'+only:'');if(CACHE.has(key))return Promise.resolve(CACHE.get(key));
 const g=new Chess(fen);
 if(g.game_over())return Promise.resolve([{cp:g.in_checkmate()?(g.turn()==='w'?-1e4:1e4):0,pv:[]}]);
 if(w.native)return api('/api/analyze',{method:'POST',body:JSON.stringify({fen,depth:d,movetime:mt||0,searchmoves:only||''})}).then(L=>{cacheSet(key,L);return L});
 const sg=g.turn()==='w'?1:-1;
 return new Promise((ok,no)=>{const Ls=[];WPEND.add(no);
  const h=e=>{const t=e.data;if(typeof t!=='string')return;
   if(t.startsWith('info')&&t.includes(' pv ')&&!/bound/.test(t)){
    const k=+(/multipv (\d+)/.exec(t)||[0,1])[1],m=/score (cp|mate) (-?\d+)/.exec(t);if(!m)return;
    let v=+m[2];if(m[1]==='mate')v=v>0?1e4-v:-1e4-v;Ls[k-1]={cp:v*sg,pv:t.split(' pv ')[1].trim().split(' ')}}
   else if(t.startsWith('bestmove')){clearTimeout(guard);w.removeEventListener('message',h);WPEND.delete(no);const o=Ls.filter(Boolean),r=o.length?o:[{cp:0,pv:[]}];cacheSet(key,r);ok(r)}};
  const guard=setTimeout(()=>{try{w.removeEventListener('message',h)}catch(_){}WPEND.delete(no);no(Object.assign(new Error('engine stopped'),{code:'engine_dead'}))},30000+d*3000+(mt||0)*2);
  w.addEventListener('message',h);w.postMessage('position fen '+fen);w.postMessage('go depth '+d+(only?' searchmoves '+only:'')+(mt?' movetime '+mt:''))})}
// Which positions deserve the deeper second look: the ones whose verdict sits within
// two win% points of a judgement boundary, and the ones that could become "great"
// because the engine's second choice is much worse than its first.
// A label is a claim about a move, and a shallow search can turn a brilliancy into a
// blunder: 11...Na4 in Byrne-Fischer reads 19 win% worse than the engine's choice at
// depth 12 and is the engine's own first choice at depth 18. So nothing gets accused
// on the quick pass. Every move that would come out as an inaccuracy or worse, every
// move sitting near a boundary, and every candidate for "great" is searched again
// deeper before its label is shown. Moves that come out clean are left alone.
function flagForDeep(p,ev,R){
 const line=i=>ev[i]&&ev[i][0]?ev[i]:[{cp:0,pv:[]}];
 const B=[CLS.EXCELLENT,CLS.GOOD,CLS.INACC,CLS.MISTAKE],accused=[],other=[];
 const sg=i=>p.fens[i].split(' ')[1]==='w'?1:-1;
 for(let i=0;i<p.moves.length;i++){
  const wB=winPct(line(i)[0].cp*sg(i)),wA=winPct((line(i).played!=null?line(i).played:line(i+1)[0].cp)*sg(i));
  const drop=Math.max(0,wB-wA);
  const near=B.some(t=>Math.abs(drop-t)<=2);
  const gap=line(i)[1]?wB-winPct(line(i)[1].cp*sg(i)):0;
  const cand=p.moves[i].uci===(line(i)[0].pv||[])[0]&&gap>=CLS.GREAT_GAP-3;
  const bad=R&&R[i]&&['inacc','mistake','blunder'].includes(R[i].k);
  // A contested position that the engine thinks was played perfectly still deserves the
  // deeper look: "no loss" from a 450ms search is not evidence that there was no loss.
  const contested=wB>15&&wB<85&&p.moves[i].uci!==(line(i)[0].pv||[])[0];
  if(bad)accused.push([i,drop]);
  else if(near||cand||contested)other.push([i,drop]);
 }
 accused.sort((a,b)=>b[1]-a[1]);
 const pick=[];
 for(const [i] of accused.concat(other)){if(!pick.includes(i)&&!pick.includes(i+1))pick.push(i);
  if(pick.length>=30)break}
 return pick.sort((a,b)=>a-b)}
async function verifyMoves(p,ev,depth,list,tk,onp,bud,capMs){
 const out=ev.slice(),t0=Date.now();let capped=false;
 for(let k=0;k<list.length;k++){
  if(tk&&tk.stop)throw CANC();
  if(Date.now()-t0>capMs){capped=true;break}
  const i=list[k];
  const L=await an(POOL[0],p.fens[i],depth,bud);
  const mv=p.moves[i];
  if(L[0]&&mv){const u=mv.uci,top=(L[0].pv||[])[0],alt=(L[1]&&L[1].pv||[])[0];
   if(u===top)L.played=L[0].cp;
   else if(u===alt)L.played=L[1].cp;
   else{const one=await an(POOL[0],p.fens[i],depth,bud,u);L.played=one&&one[0]?one[0].cp:null}}
  out[i]=L;
  onp(k+1,list.length);
 }
 // When the stage hits its cap the deeper numbers only cover some positions, so the
 // figure is labelled with the depth every position really got.
 JUDGE_D=capped?DEPTH:depth;
 return out}
async function analyzeAll(fens,d,onp,tk,mt,moves){const out=new Array(fens.length);let next=0,done=0;
 // The score of the move that was played comes from the same position and the same
 // search as the score of the best move. Borrowing the next position's evaluation
 // instead mixes two searches, and at any depth that noise looks like a real loss.
 const step=async w=>{while(next<fens.length){if(tk&&tk.stop)throw CANC();const i=next++;
  const L=await an(w,fens[i],d,mt);
  if(moves&&moves[i]&&L[0]){const u=moves[i].uci,top=(L[0].pv||[])[0],alt=(L[1]&&L[1].pv||[])[0];
   if(u===top)L.played=L[0].cp;else if(u===alt)L.played=L[1].cp;
   else{const p=await an(w,fens[i],d,mt,u);L.played=p&&p[0]?p[0].cp:null}}
  out[i]=L;if(tk&&tk.stop)throw CANC();onp(++done)}};
 await Promise.all(POOL.map(step));return out}
const BUDGET={18:450,20:900,22:1800,24:3200};   // hard per-position time cap in ms, by level
const depths=()=>MODE==='app'&&KIND!=='wasm'&&KIND!=='asm'?[18,20,22,24]:[12,14,16,18];
function fillDepth(){const s=$('#dp'),n=[L('سريع','Fast'),L('متوازن','Balanced'),L('قوي','Strong'),L('أقصى','Max')],d=depths(),cap=MODE==='app'&&KIND!=='wasm'&&KIND!=='asm';s.innerHTML=d.map((v,i)=>`<option value="${v}"${i===SET.di?' selected':''}>${n[i]} (${cap?(BUDGET[v]/1000).toFixed(1)+'s · '+v:v})</option>`).join('');syncDD()}
function syncDD(){const s=$('#dp'),lab=$('#ddlab'),m=$('#ddm');if(!s||!lab||!m)return;const o=[...s.options];const cur=s.selectedIndex<0?0:s.selectedIndex;lab.textContent=o[cur]?o[cur].textContent:'';m.innerHTML=o.map((op,i)=>`<button type="button" role="option" data-di="${i}" aria-selected="${i===cur}"><span>${op.textContent}</span><svg class="i tick"><use href="#i-check"/></svg></button>`).join('')}
function closeDD(){const d=$('#ddp');if(!d)return;d.setAttribute('data-ddopen','0');const m=$('#ddm');if(m)m.hidden=true;const b=$('#ddb');if(b){b.setAttribute('aria-expanded','false');const ch=b.querySelector('.ddc');if(ch)ch.style.transform='rotate(-90deg)'}}
/* ---------- fen helpers ---------- */
function fenGrid(fen){const o={};fen.split(' ')[0].split('/').forEach((r,y)=>{let x=0;for(const c of r){if(/\d/.test(c))x+=+c;else{o['abcdefgh'[x]+(8-y)]=(c===c.toUpperCase()?'w':'b')+c.toUpperCase();x++}}});return o}
function epOk(o,turn,ep){ // the en passant target, kept only while the position still supports it
 if(!ep||!o||!/^[a-h][36]$/.test(ep))return '-';
 const t=turn||'w',r=+ep[1];
 if(t==='w'?r!==6:r!==3)return '-';
 const f=ep[0],rk=t==='w'?'5':'4',back=f+rk,pawn=(t==='w'?'b':'w')+'P',mine=t+'P',i='abcdefgh'.indexOf(f);
 if(o[back]!==pawn)return '-';
 return (o['abcdefgh'[i-1]+rk]===mine||o['abcdefgh'[i+1]+rk]===mine)?ep:'-'}
function gridFen(o,turn,ep){const s=[];for(let r=8;r>=1;r--){let e=0,row='';for(const f of 'abcdefgh'){const p=o[f+r];if(!p)e++;else{if(e){row+=e;e=0}row+=p[0]==='w'?p[1]:p[1].toLowerCase()}}if(e)row+=e;s.push(row)}
 let c='';if(o.e1==='wK'){if(o.h1==='wR')c+='K';if(o.a1==='wR')c+='Q'}if(o.e8==='bK'){if(o.h8==='bR')c+='k';if(o.a8==='bR')c+='q'}
 return s.join('/')+' '+(turn||'w')+' '+(c||'-')+' '+epOk(o,turn,ep)+' 0 1'}
/* ---------- game logic ---------- */
function parse(txt){
 // Some exporters write castling with zeros; chess.js only accepts O-O. Normalise first.
 txt=String(txt).replace(/\b0-0-0\b/gi,'O-O-O').replace(/\b0-0\b/gi,'O-O');
 const bad=()=>new Error(L('ملف PGN غير صالح أو فارغ. تأكد من نسخه كاملًا.','Invalid or empty PGN. Make sure you copied it completely.'));
 const g=new Chess();if(!g.load_pgn(txt,{sloppy:true})||!g.history().length)throw bad();
 const hd=g.header(),b=hd.FEN?new Chess(hd.FEN):new Chess(),fens=[b.fen()],moves=[];
 for(const m of g.history({verbose:true})){const r=b.move({from:m.from,to:m.to,promotion:m.promotion});
  // A [FEN] header whose castling rights or side to move do not match the moves makes this
  // null; say the PGN is invalid instead of throwing "cannot read properties of null".
  if(!r)throw bad();
  moves.push({san:r.san,cap:r.captured,from:r.from,to:r.to,color:r.color,uci:r.from+r.to+(r.promotion||'')});fens.push(b.fen())}
 return{fens,moves,hd,meta:{}}}
function mat(fen,c){let s=0;for(const row of new Chess(fen).board())for(const p of row)if(p)s+=VAL[p.type]*(p.color===c?1:-1);return s}
let OP,OPRE;
function opInit(){if(OP)return;OP=JSON.parse($('#op').textContent);OPRE=CLOpenings.prefixSet(OP)}
function evaluate(){
 opInit();const sn=P.moves.map(m=>m.san.replace(/[+#]/g,''));let bk=0;P.open='';
 // bk is how many moves the game stayed in the book: a move is only left unjudged as "book"
 // while the game is still following it.
 if(!P.hd.FEN){const opn=CLOpenings.analyse(sn,OP,OPRE);P.open=opn.name;bk=opn.depth}
 // EV[i] holds the engine's lines for the position before move i. The server hands every
 // score back from White's side, and every judgement here is made from the mover's side,
 // so each score is flipped into the mover's frame at the point it is read. Reading them
 // in White's frame is what let Black's mistakes score as perfect: a move that helped
 // White looked like a gain for whoever played it, so Black could never lose accuracy.
 const line=i=>EV[i]&&EV[i][0]?EV[i]:[{cp:0,pv:[]}];
 const sg=i=>P.fens[i].split(' ')[1]==='w'?1:-1;
 const pv=(i,k)=>{const l=line(i)[k];return l&&l.pv&&l.pv[0]?l.pv[0]:null};
 const wBefore=i=>winPct(line(i)[0].cp*sg(i));      // best available, from the mover's side
 // The played move's own score, when the analysis has it; otherwise the next
 // position's evaluation is the only evidence there is.
 // A position with neither a played score nor a line of its own is unknown, not zero: the
 // zero fallback made a move that walks into mate read as free, so it is filled from the
 // board (a checkmate after the move is a mate against the mover) or left unknown.
 const afterCp=i=>{const L=line(i);if(L.played!=null)return L.played;
  const nx=EV[i+1]&&EV[i+1][0];if(nx&&typeof nx.cp==='number')return nx.cp;
  const g=new Chess(P.fens[i+1]||P.fens[i]);if(g.in_checkmate())return g.turn()==='w'?-1e4:1e4;
  return null};
 const wAfter=i=>{const c=afterCp(i);return c==null?wBefore(i):winPct(c*sg(i))}
 const sacrificeAt=(i,m)=>{
  if(m.uci!==pv(i,0))return false;
  const reply=pv(i+1,0);
  if(!reply||reply.slice(2,4)!==m.to)return false;  // nothing attacks the square it moved to
  const g=new Chess(P.fens[i+1]),r=g.move({from:reply.slice(0,2),to:reply.slice(2,4),promotion:reply[4]});
  if(!r||!r.captured)return false;
  return mat(P.fens[i+1],m.color)<=mat(P.fens[i],m.color)-2;
 };
 R=P.moves.map((m,i)=>{
  const alts=line(i).map(x=>({uci:x.pv&&x.pv[0],w:winPct(x.cp*sg(i))}));
  const prev=i?P.moves[i-1]:null;
  const ac=afterCp(i),cpBest=line(i)[0].cp*sg(i),cpPlayed=(ac==null?line(i)[0].cp:ac)*sg(i);
  const j=judgeOne({uci:m.uci,best:pv(i,0),alts,legalCount:new Chess(P.fens[i]).moves().length,
   isRecapture:!!(prev&&prev.cap&&m.cap&&prev.to===m.to),sacrifice:sacrificeAt(i,m),
   wBefore:wBefore(i),wAfter:wAfter(i),cpBest,cpPlayed});
  // A known opening line is not an excuse for a bad move: book only masks moves that
  // are also sound. Anything the engine scores as a real loss is judged on its merits.
  // A book move that hands over mate is not book, whatever the book says: this is the same
  // test lossPct makes, applied before the mask instead of after it.
  const bkm=i<bk&&j.k!=='brilliant'&&j.k!=='great'&&j.loss<CLS.GOOD&&!(cpPlayed<=-9000&&!(cpBest<=-9000));
  return{k:bkm?'book':j.k,loss:bkm?0:j.loss,acc:bkm?100:j.acc,forced:j.forced,exempt:j.exempt,best:pv(i,0),m}
 });
 // White's win% at every position, which is what the accuracy calculation reads.
 P.winW=P.fens.map((f,i)=>winPct(line(i)[0].cp));
 P.acc=gameAccuracy(P.winW,R);
}
function sanOf(i,u){const m=new Chess(P.fens[i]).move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});return m?m.san:u}
function pvSan(fen,pv,n=6){const g=new Chess(fen),o=[];for(const u of pv.slice(0,n)){const tn=g.turn(),num=g.fen().split(' ')[5],m=g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});if(!m)break;o.push({san:m.san,color:tn,num:tn==='w'?num+'.':(o.length?'':num+'…')})}return o}
const PN={p:['بيدق','pawn'],n:['حصان','knight'],b:['فيل','bishop'],r:['رخ','rook'],q:['وزير','queen'],k:['ملك','king']},pn=x=>PN[x][SET.lang==='ar'?0:1];
/* A signed number in Arabic prose: the bidi algorithm otherwise puts the minus on the right of
   the digits, which disagrees with the eval column on the same screen. The isolate pins it. */
const numIso=t=>'\u2066'+t+'\u2069';
function why(i){
 const r=R[i],m=r.m,sg=m.color==='w'?1:-1,o=[],bc=EV[i][0].cp*sg,ac=EV[i+1][0].cp*sg;
 if(bc>=9000&&ac<9000)o.push(L('أهدر كش مات إجباري.','Missed a forced checkmate.'));else if(ac<=-9000)o.push(L('هذه الحركة سمحت للخصم بكش مات.','This move allows checkmate.'));
 const rp=EV[i+1][0].pv[0];
 if(rp&&!o.length){const g=new Chess(P.fens[i+1]),x=g.move({from:rp.slice(0,2),to:rp.slice(2,4),promotion:rp[4]});
  if(x&&x.captured&&mat(g.fen(),m.color)<=mat(P.fens[i],m.color)-2)o.push(L(`سيرد الخصم بـ ${x.san} ويأخذ ${pn(x.captured)} دون تعويض.`,`${x.san} wins a ${pn(x.captured)} for free.`))}
 if(r.best&&r.best!==m.uci&&!o.length){const g=new Chess(P.fens[i]),x=g.move({from:r.best.slice(0,2),to:r.best.slice(2,4),promotion:r.best[4]});
  if(x&&x.captured&&!m.cap&&x.captured!=='p')o.push(L(`أهدر فرصة أخذ ${pn(x.captured)} بـ ${x.san}.`,`Missed ${x.san}, winning a ${pn(x.captured)}.`));
  else if(x&&/[+#]/.test(x.san)&&!/[+#]/.test(m.san))o.push(L(`كان هناك كش قوي: ${x.san}.`,`There was a strong check: ${x.san}.`))}
 // The sentence is the mover's story, and the eval column beside it is White's: two sign frames
 // side by side, with nothing on screen to say which is which. So the sentence carries no sign at
 // all. It says what the move cost the side that played it, in the same idiom as the eval card.
 // The chips above the sentence print the eval rounded to a tenth, and a player subtracts what he
 // sees. Rounding each chip on its own makes 2.9 and 5.3 sit over a sentence saying 2.5, so the
 // sentence is built from those same printed numbers, never from the raw centipawns.
 if(!o.length){const shown=c=>(c<0?-1:1)*Number((Math.abs(c)/100).toFixed(1)),b1=shown(bc),a1=shown(ac);
  const side=m.color==='w'?L('الأبيض','White'):L('الأسود','Black');
  if(Math.abs(bc)>=9000||Math.abs(ac)>=9000)o.push(L('تغيّر التقييم جوهريًا على هذه الحركة.','The evaluation swung sharply on that move.'));
  else{const pts=Math.abs(b1-a1).toFixed(1),up=a1>b1;
   if(pts==='0.0')o.push(L('لم تغيّر الحركة التقييم.','That move did not change the evaluation.'));
   else o.push(up?L(`كسب ${side} ${pts} نقطة على هذه الحركة.`,`${side} gained ${pts} points on that move.`)
                  :L(`خسر ${side} ${pts} نقطة على هذه الحركة.`,`${side} lost ${pts} points on that move.`))}}
 return o}
function outcome(){
 const h=P.hd,g=new Chess(P.fens[P.fens.length-1]),t=(h.Termination||'').toLowerCase(),r=h.Result;
 const w=r==='1-0'?'w':r==='0-1'?'b':r==='1/2-1/2'?'d':g.in_checkmate()?(g.turn()==='w'?'b':'w'):null;
 let k=g.in_checkmate()?'mate':/استسلام|resign/.test(t)?'resign':/انسحاب|abandon/.test(t)?'abandon':/وقت|time/.test(t)?'time':null;
 if(w==='d'||!k){if(w==='d')k=g.in_stalemate()||/stalemate|جمود/.test(t)?'stale':/repetition|تكرار/.test(t)||g.in_threefold_repetition()?'rep':/insufficient|نقص|كفاية/.test(t)||g.insufficient_material()?'insuf':/50|خمسين/.test(t)?'fifty':'agree';else k='end'}
 return{w,k}}
const REASON={mate:['بالكش مات','by checkmate'],resign:['بالاستسلام','by resignation'],time:['على الوقت','on time'],abandon:['بالانسحاب','by abandonment'],stale:['بالجمود','by stalemate'],rep:['بالتكرار','by repetition'],insuf:['بنقص القوة','by insufficient material'],fifty:['بقاعدة الـ50 نقلة','by the 50-move rule'],agree:['بالاتفاق','by agreement'],end:['','']};
function resultText(){const o=outcome(),h=P.hd,wn=h.White||L('الأبيض','White'),bn=h.Black||L('الأسود','Black'),r=REASON[o.k][SET.lang==='ar'?0:1];
 if(o.w==='d')return L(`تعادل ${r}`,`Draw ${r}`.trim());if(!o.w)return L('انتهت اللعبة','Game over');
 const n=o.w==='w'?wn:bn;return L(`فاز ${n} ${r}`.trim(),`${n} won ${r}`.trim())}
function kingsOf(gr){const o={};for(const s in gr)if(gr[s][1]==='K')o[gr[s][0]]=s;return o}
function lineInfo(){
 const r=cur?R[cur-1]:null,alt=r&&r.loss>=5,bi=alt?cur-1:cur,pv=EV[bi][0].pv.slice(0,5);if(!pv.length)return null;
 const g=new Chess(P.fens[bi]),fens=[g.fen()],ms=[],sans=[],nums=[],cols=[];
 // A numbered pair is numbered once: 1. e4 e5, not 1. e4 1... e5. Only the first move of the
 // line carries a number when Black moves first, which is what the notation does everywhere.
 for(const u of pv){const tn=g.turn(),nm=g.fen().split(' ')[5],m=g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});if(!m)break;ms.push(m);sans.push(m.san);cols.push(tn);nums.push(tn==='w'?nm+'.':(ms.length===1?nm+'…':''));fens.push(g.fen())}
 return{bi,alt,fens,ms,sans,nums,cols}}

/* ---------- sound: your own files (Settings → Sounds), with a built-in fallback ---------- */
const SN=['move','capture','castle','check','promote','checkmate','draw','stalemate','correct','wrong'];
const SBUF={};let AC,NB;
function actx(){if(!AC){AC=new(window.AudioContext||window.webkitAudioContext)();const n=AC.sampleRate*.3,bf=AC.createBuffer(1,n,AC.sampleRate),d=bf.getChannelData(0);for(let i=0;i<n;i++)d[i]=Math.random()*2-1;NB=bf}if(AC.state==='suspended')AC.resume();return AC}
function knock(t0,o={}){const{f=180,nf=900,q=1.2,d=.07,g=.5,nd=.045}=o,a=actx(),t=a.currentTime+t0,v=SET.vol;
 const n=a.createBufferSource();n.buffer=NB;const bp=a.createBiquadFilter();bp.type='bandpass';bp.frequency.value=nf;bp.Q.value=q;const ng=a.createGain();ng.gain.setValueAtTime(g*v,t);ng.gain.exponentialRampToValueAtTime(.001,t+nd);n.connect(bp);bp.connect(ng);ng.connect(a.destination);n.start(t);n.stop(t+nd+.02);
 const s=a.createOscillator(),sg=a.createGain();s.type='sine';s.frequency.setValueAtTime(f*1.6,t);s.frequency.exponentialRampToValueAtTime(f,t+.03);sg.gain.setValueAtTime(g*.9*v,t);sg.gain.exponentialRampToValueAtTime(.001,t+d);s.connect(sg);sg.connect(a.destination);s.start(t);s.stop(t+d+.02)}
function note(t0,f,d,g,type='sine'){const a=actx(),t=a.currentTime+t0,o=a.createOscillator(),gn=a.createGain();o.type=type;o.frequency.value=f;gn.gain.setValueAtTime(.0001,t);gn.gain.exponentialRampToValueAtTime(Math.max(.001,g*SET.vol),t+.015);gn.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(gn);gn.connect(a.destination);o.start(t);o.stop(t+d+.03)}
const SYN={move:()=>knock(0,{f:190,nf:1100}),capture:()=>{knock(0,{f:150,nf:1500,g:.7,d:.1,nd:.07});knock(.05,{f:230,nf:2000,g:.4,d:.05})},castle:()=>{knock(0,{f:200,nf:1000});knock(.11,{f:170,nf:900,g:.55})},
 check:()=>{knock(0,{f:190,nf:1200,g:.6});note(.05,1175,.22,.12,'triangle')},promote:()=>{knock(0,{f:190,nf:1100});note(.06,660,.12,.1);note(.13,990,.2,.1)},
 checkmate:()=>{knock(0,{f:150,nf:1000,g:.75,d:.18,nd:.08});note(.05,440,.85,.2,'triangle');note(.05,554,.85,.15,'triangle');note(.05,659,.8,.1)},
 draw:()=>{note(0,659,.35,.18);note(.22,523,.5,.18)},stalemate:()=>{note(0,440,.2,.16,'triangle');note(.18,349,.2,.16,'triangle');note(.36,294,.5,.16,'triangle')},
 correct:()=>{note(0,660,.12,.14);note(.1,880,.22,.14)},wrong:()=>note(0,150,.2,.2,'sawtooth')};
const SAUD={};   // HTMLAudio fallback (used when the page is opened straight from disk: file://)
function play(n){if(!SET.snd)return;try{const bf=SBUF[n];
 if(bf){const a=actx(),s=a.createBufferSource(),g=a.createGain();s.buffer=bf;g.gain.value=Math.max(.01,SET.vol);s.connect(g);g.connect(a.destination);s.start()}
 else if(SAUD[n]){const a=SAUD[n].cloneNode();a.volume=Math.max(.01,Math.min(1,SET.vol));a.play().catch(()=>{})}
 else SYN[n]()}catch(e){}}
function snd(m){if(!m)return;const s=m.san||'';let k=/O-O/.test(s)?'castle':/=/.test(s)?'promote':(m.cap||m.captured)?'capture':'move';if(/#/.test(s))k='checkmate';else if(/\+/.test(s))k='check';play(k)}
const sndEnd=o=>{if(!o)return;const k=o.k==='mate'?'checkmate':o.k==='stale'?'stalemate':'draw';setTimeout(()=>play(k),260)};
const sfx=k=>play(k==='ok'?'correct':k==='bad'?'wrong':k);
/* sound files: put them in the "sounds" folder next to index.html, named exactly like the events (any of .mp3 .wav .ogg .m4a) */
function probeAudio(n){return new Promise(res=>{const ex=['mp3','wav','ogg','m4a'];let i=0;
 const next=()=>{if(i>=ex.length)return res(null);const a=new Audio();a.preload='auto';a.onloadedmetadata=()=>res(a);a.onerror=()=>{i++;next()};a.src=`sounds/${n}.${ex[i]}`};next()})}
async function loadSounds(){if(MODE==='web')return;
 if(location.protocol==='file:'){await Promise.all(SN.map(async n=>{const a=await probeAudio(n);if(a)SAUD[n]=a}));console.info('[ChessLens] custom sounds (file mode):',Object.keys(SAUD).join(', ')||'none');return}
 const get=async f=>{try{const r=await fetch('sounds/'+f);if(!r.ok||/text\/html/.test(r.headers.get('content-type')||''))return null;return await actx().decodeAudioData(await r.arrayBuffer())}catch(e){return null}};
 let list=null;try{const r=await fetch('sounds/index.json');if(r.ok&&/json/.test(r.headers.get('content-type')||''))list=await r.json()}catch(e){}
 await Promise.all(SN.map(async n=>{const files=list?list.filter(f=>f.split('.')[0]===n):['mp3','wav','ogg','m4a'].map(x=>n+'.'+x);
  for(const f of files){const bf=await get(f);if(bf){SBUF[n]=bf;return}}}));
 console.info('[ChessLens] custom sounds:',Object.keys(SBUF).join(', ')||'none (built-in sounds are used)')}
/* ---------- board drawing ---------- */
function endBadge(e,col){const d=e.w==='d',win=e.w===col,bg=d?'#8b8b8b':win?'#81b64c':'#e0463f';
 return `<u style="background:${bg}">${d?'=':win?ic('crown'):e.k==='mate'?'#':e.k==='time'?ic('clock'):ic('flag')}</u>`}
function arrowSvg(a,fl,col){
 col=col||'#7fb13c';const pt=s=>{const f='abcdefgh'.indexOf(s[0]),r=+s[1]-1;return[(fl?7-f:f)+.5,(fl?r:7-r)+.5]};
 const p=pt(a.slice(0,2)),q=pt(a.slice(2,4)),d=Math.hypot(q[0]-p[0],q[1]-p[1]);if(!d)return'';const ux=(q[0]-p[0])/d,uy=(q[1]-p[1])/d,e=[q[0]-ux*.3,q[1]-uy*.3];
 return`<line x1="${p[0]}" y1="${p[1]}" x2="${e[0]}" y2="${e[1]}" stroke="${col}" stroke-width=".17" opacity=".85" stroke-linecap="round"/><polygon points="${q[0]},${q[1]} ${e[0]-uy*.2},${e[1]+ux*.2} ${e[0]+uy*.2},${e[1]-ux*.2}" fill="${col}" opacity=".85"/>`}
// Coordinates sit in the gutter outside the squares, in the same place and weight on
// every board, and they turn with the board when it is flipped.
function boardCoords(el,fl){
 const w=el.parentNode;if(!w||!w.classList.contains('bwrap'))return;
 w.querySelectorAll('.crd').forEach(n=>n.remove());
 const r=document.createElement('div');r.className='crd crd-r'+(fl?' fl':'');
 for(let i=0;i<8;i++)r.innerHTML+=`<span>${fl?i+1:8-i}</span>`;
 const f=document.createElement('div');f.className='crd crd-f'+(fl?' fl':'');
 for(let i=0;i<8;i++)f.innerHTML+=`<span>${'abcdefgh'[fl?7-i:i]}</span>`;
 w.appendChild(r);w.appendChild(f);
}
function drawBoard(el,o){
 const gr=o.grid||fenGrid(o.fen),fl=o.flip;let h='';
 for(let y=0;y<8;y++)for(let x=0;x<8;x++){
  const f=fl?7-x:x,rk=fl?y:7-y,n='abcdefgh'[f]+(rk+1),p=gr[n];let b='';
  if(o.end&&(n===o.end.ws||n===o.end.bs))b=endBadge(o.end,n===o.end.ws?'w':'b');
  else if(o.badge&&n===o.badge.sq)b=`<u style="background:${CL[o.badge.k].c}">${clg(o.badge.k)}</u>`;
  h+=`<div class="sq ${(f+rk)%2?'l':'d'}${o.lm&&(n===o.lm.from||n===o.lm.to)?' h':''}${o.tg&&o.tg.has(n)?(p?' tc':' t'):''}${n===o.sel?' s':''}${n===o.check?' ck':''}${o.an&&o.an.sq&&o.an.sq.has(n)?' an':''}" data-sq="${n}">${p?`<svg class="pc" viewBox="0 0 50 50"><use href="#${p}"/></svg>`:''}${b}</div>`}
 el.className='bd '+(SET.board||'green');el.innerHTML=h+'<svg class="ov" viewBox="0 0 8 8">'+(o.arrow?arrowSvg(o.arrow,fl):'')+((o.an&&o.an.ar)?o.an.ar.map(a=>arrowSvg(a,fl,'#ffb43a')).join(''):'')+'</svg>';boardCoords(el,fl)}
// The promotion picker: the four pieces stacked on the promotion file, board style.
// It owns its own Escape handler and closes itself if the board is clicked elsewhere.
let PROMO_KEY=null;
function promoLayer(el,promo,fl,ex){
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
 box.innerHTML=promo.options.map(k=>`<button type="button" data-promo="${k}" title="${k.toUpperCase()}"><svg viewBox="0 0 50 50"><use href="#${promo.color}${k.toUpperCase()}"/></svg></button>`).join('');
 el.appendChild(box);
 const dropKey=()=>{if(PROMO_KEY){document.removeEventListener('keydown',PROMO_KEY,true);PROMO_KEY=null}};
 const close=()=>{ex.promo=null;dropKey();ex.render()};
 const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}};
 PROMO_KEY=key;document.addEventListener('keydown',key,true);
 box.addEventListener('pointerdown',e=>{
  const b=e.target.closest('button[data-promo]');
  e.preventDefault();e.stopPropagation();
  if(!b)return;
  dropKey();
  ex.choosePromotion(b.dataset.promo)});
}
function setEval(w,cp,fl){const eb=w.querySelector('.eb'),b=w.querySelector('.ebw'),t=w.querySelector('.ebt'),h=wpf(cp);
 b.style.height=h+'%';b.style.setProperty('--h',h+'%');eb.classList.toggle('fl',fl);t.textContent=evTxt(cp);
 const gv=document.getElementById('ghev');if(gv&&w&&w.id==='bw1')gv.textContent=evTxt(cp);
 // The number rides at the level it describes rather than at the end of the bar, which is what
 // turns a strip of two colours into a gauge you can read at a glance.
 t.style.top='calc('+(fl?h:100-h)+'% - 9px)';t.style.bottom='auto'}
function animMove(el,from,to,fl){const d=el.querySelector(`.sq[data-sq="${to}"] .pc`);if(!d||!d.animate)return;
 const fx='abcdefgh'.indexOf(from[0])-'abcdefgh'.indexOf(to[0]),fy=(+to[1])-(+from[1]);
 // a short eased slide with a small lift, so the piece reads as picked up and set down
 // Motion blur: the piece smears while it travels and is sharp the instant it lands, so the
 // eye reads speed without the final position ever being soft. Small radius, short hold.
 const tx=(fl?-fx:fx)*100,ty=(fl?-fy:fy)*100;
 d.animate([{transform:`translate(${tx}%,${ty}%) scale(1.06)`,filter:'blur(0px)',offset:0},
            {transform:`translate(${(tx*.42).toFixed(2)}%,${(ty*.42).toFixed(2)}%) scale(1.04)`,filter:'blur(1.7px)',offset:.34},
            {transform:'translate(0,0) scale(1.02)',filter:'blur(.5px)',offset:.8},
            {transform:'none',filter:'blur(0px)',offset:1}],{duration:190,easing:'cubic-bezier(.2,.8,.3,1)'})}
function boardStatus(fen){const g=new Chess(fen),o={check:null,end:null};
 if(g.in_checkmate())o.end={w:g.turn()==='w'?'b':'w',k:'mate'};
 else if(g.in_stalemate())o.end={w:'d',k:'stale'};
 else if(g.in_draw())o.end={w:'d',k:g.insufficient_material()?'insuf':g.in_threefold_repetition()?'rep':'fifty'};
 if(g.in_check()){const gr=fenGrid(fen);for(const s in gr)if(gr[s]===g.turn()+'K')o.check=s}
 return o}
/* drag & drop (mouse + touch) with click-to-move fallback */
let DR=null,PALDRAG=false;
const sqFromPt=(el,x,y,fl)=>{const r=el.getBoundingClientRect(),fx=(x-r.left)/r.width*8,fy=(y-r.top)/r.height*8;if(fx<0||fx>=8||fy<0||fy>=8)return null;const f=fl?7-Math.floor(fx):Math.floor(fx),rk=fl?Math.floor(fy):7-Math.floor(fy);return 'abcdefgh'[f]+(rk+1)};
function ghost(pid,size){const g=document.createElementNS('http://www.w3.org/2000/svg','svg');g.setAttribute('viewBox','0 0 50 50');g.setAttribute('class','ghost');g.style.width=g.style.height=(size*1.18)+'px';g.innerHTML=`<use href="#${pid}"/>`;document.body.appendChild(g);return g}
/* a drop that isn't a legal move sends the piece back to its square instead of vanishing */
function snapBack(g,el,sq,fl){if(!g||!g.parentNode)return;const r=el.getBoundingClientRect(),n=r.width/8,f='abcdefgh'.indexOf(sq[0]),rk=+sq[1]-1;
 g.style.transition='left .17s cubic-bezier(.2,.8,.3,1),top .17s cubic-bezier(.2,.8,.3,1),opacity .17s linear';
 g.style.left=(r.left+(fl?7-f:f)*n+n/2)+'px';g.style.top=(r.top+(fl?rk:7-rk)*n+n/2)+'px';g.style.opacity='0';
 setTimeout(()=>g.remove(),190)}
const hover=(el,t)=>{el.querySelectorAll('.sq.ho').forEach(x=>x.classList.remove('ho'));if(t){const q=el.querySelector(`.sq[data-sq="${t}"]`);if(q)q.classList.add('ho')}};
function clearAN(){AN.ar=[];AN.sq=new Set()}
function toggleANSq(q){if(AN.sq.has(q))AN.sq.delete(q);else AN.sq.add(q)}
function toggleANArrow(a){AN.ar=AN.ar.includes(a)?AN.ar.filter(x=>x!==a):AN.ar.concat([a])}
function attachDrag(el,h){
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
 el.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===2){const q=sqFromPt(el,e.clientX,e.clientY,h.flip());if(!q)return;e.preventDefault();ANR={el,q,x:e.clientX,y:e.clientY};try{el.setPointerCapture(e.pointerId)}catch(_){}}},true);
 el.addEventListener('pointerup',e=>{if(!ANR||ANR.el!==el)return;const from=ANR.q;ANR=null;
  const t=sqFromPt(el,e.clientX,e.clientY,h.flip());
  if(t&&t!==from){toggleANArrow(from+t)}
  else{const touched=AN.ar.some(a=>a.startsWith(from)||a.endsWith(from))||AN.sq.has(from);
   if(touched){AN.ar=AN.ar.filter(a=>!a.startsWith(from)&&!a.endsWith(from));AN.sq.delete(from)}
   else if(AN.ar.length||AN.sq.size){clearAN()}
   else{toggleANSq(from)}}
  if(h.ann)h.ann()},true)}
/* ---------- explorer (what-if analysis) ---------- */
const START='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
class Explorer{
 constructor(c){this.c=c;this.on=false;this.note='';this.reset(START)}
 reset(fen){this.lock=false;this.fen0=fen;this.fen=fen;this.hist=[];this.fut=[];this.lm=null;this.sel=null;this.cp=null;this.lines=null;this.tok=0;this.status=''}
 start(fen){this.reset(fen);this.on=true;this.render();this.analyze()}
 gameFor(sq){const g0=new Chess(this.fen),p=g0.get(sq);if(!p||p.color!==g0.turn())return null;return g0}   // only the side to move may be moved
 movesFor(sq){const g=this.gameFor(sq);return g?g.moves({square:sq,verbose:true}):[]}
 select(sq){this.sel=new Chess(this.fen).get(sq)?sq:null;this.render()}
 tryMove(from,to){if(this.lock){this.sel=null;this.render();return false}const g=this.gameFor(from);this.sel=null;
 if(!g){this.promo=null;this.render();return false}
 if(g.get(to)&&g.get(to).type==='k'){this.promo=null;this.render();return false}   // a king is never captured: that is check or mate
 // A pawn reaching the last rank is a choice, not a default. Nothing is committed
 // until the player picks the piece.
 const pc=g.get(from);
 if(pc&&pc.type==='p'&&(to[1]==='8'||to[1]==='1')){
  const legal=g.moves({square:from,verbose:true}).filter(m=>m.to===to);
  if(!legal.length){this.promo=null;this.render();return false}
  const opts=[];legal.forEach(m=>{if(m.promotion&&opts.indexOf(m.promotion)<0)opts.push(m.promotion)});
  this.promo={from,to,color:pc.color,options:['q','r','b','n'].filter(k=>opts.indexOf(k)>=0)};
  this.render();return false}
 this.promo=null;
 const m=g.move({from,to});if(m){this.push(m,g);return true}this.render();return false}
 choosePromotion(k){const p=this.promo;if(!p)return;this.promo=null;
  const g=new Chess(this.fen),m=g.move({from:p.from,to:p.to,promotion:k});
  if(m)this.push(m,g);else this.render()}
 click(sq){if(this.sel&&this.sel!==sq&&this.tryMove(this.sel,sq))return;const g=new Chess(this.fen),p=g.get(sq);this.sel=(p&&p.color===g.turn()&&this.sel!==sq)?sq:null;this.render()}
 push(m,g){this.fut=[];this.hist.push({san:m.san,color:m.color,from:m.from,to:m.to,fen:g.fen()});this.fen=g.fen();this.lm={from:m.from,to:m.to};snd(m);
  if(g.in_checkmate())setTimeout(()=>play('checkmate'),300);else if(g.in_stalemate())setTimeout(()=>play('stalemate'),300);else if(g.in_draw())setTimeout(()=>play('draw'),300);
  this.render(true);if(this.c.onMove)this.c.onMove(m,this);else this.analyze()}
 undo(){if(this.lock||!this.hist.length)return;this.fut.push(this.hist.pop());const l=this.hist[this.hist.length-1];this.fen=l?l.fen:this.fen0;this.lm=l?{from:l.from,to:l.to}:null;this.sel=null;this.render();this.analyze()}
 redo(){if(this.lock||!this.fut.length)return;const h=this.fut.pop();this.hist.push(h);this.fen=h.fen;this.lm={from:h.from,to:h.to};this.sel=null;this.render(true);this.analyze()}
 async analyze(){const tk=++this.tok;this.status='load';this.render();
  try{await ensureEngine();if(tk!==this.tok)return;const Ls=await an(POOL[0],this.fen,Math.min(DEPTH,18),1200);if(tk!==this.tok)return;
   this.cp=Ls[0].cp;this.lines=Ls.map(l=>({cp:l.cp,pv:pvSan(this.fen,l.pv)}));this.status=''}catch(e){this.status='err'}
  if(tk===this.tok)this.render()}
 render(anim){const c=this.c,fl=c.flip(),gr=fenGrid(this.fen),st=boardStatus(this.fen),K=kingsOf(gr),tg=this.sel?new Set(this.movesFor(this.sel).map(m=>m.to)):null;
  drawBoard($(c.bd),{grid:gr,flip:fl,lm:this.lm,sel:this.sel,tg,check:st.check,end:st.end&&K.w&&K.b?{ws:K.w,bs:K.b,w:st.end.w,k:st.end.k}:null});
  promoLayer($(c.bd),this.promo,fl,this);
  if(this.cp!=null)setEval($(c.wrap),st.end?(st.end.w==='d'?0:st.end.w==='w'?1e4:-1e4):this.cp,fl);
  if(anim&&this.lm)animMove($(c.bd),this.lm.from,this.lm.to,fl);
  const el=$(c.lines);if(!el)return;
  const mvs=this.hist.map((h,i)=>`<span class="btn sm" style="pointer-events:none">${fig(h.san,h.color,h.color==='w'?(Math.floor(i/2)+1)+'.':'')}</span>`).join('');
  const ls=st.end?`<div><b>${st.end.k==='mate'?'#':'='}</b><span>${st.end.k==='mate'?L('كش مات','Checkmate'):st.end.k==='stale'?L('تعادل بالجمود','Stalemate'):L('تعادل','Draw')}</span></div>`:(!RT&&this.lines)?this.lines.map(l=>`<div><b>${evTxt(l.cp)}</b><span>${l.pv.map(x=>fig(x.san,x.color,x.num)).join(' ')}</span></div>`).join(''):'';
  el.innerHTML=`${RT?`<div class="exn">${L('تمرين','Exercise')} ${RT.k+1} <span class="of">/ ${RT.L.length}</span></div>`:''}<div class="lb">${this.note||''}</div>${c.noAct?'':`<div class="row act">${c.btns?c.btns(this):''}${this.lock?'':`<button class="btn sm ico" data-x="undo" title="${L('تراجع','Undo')}" aria-label="${L('تراجع','Undo')}">${ic('undo-2')}</button><button class="btn sm ico" data-x="reset" title="${L('من البداية','Reset')}" aria-label="${L('من البداية','Reset')}">${ic('rotate-ccw')}</button>`}</div>`}${mvs?`<div class="ch">${mvs}</div>`:''}<div class="ln"${ls?'':' hidden'}>${st.end?ls:this.status==='load'?`<div><span class="sp"></span> ${L('جارٍ التحليل…','Analyzing…')}</div>`:this.status==='err'?`<div class="err">${L('المحرك غير متاح','Engine unavailable')}</div>`:ls}</div>`}
}
const EX=new Explorer({bd:'#bd1',wrap:'#bw1',lines:'#ln',flip:()=>flip,onMove:(m,x)=>RT?retryCheck(m):x.analyze(),btns:x=>`<button class="btn sm" data-x="back">${ic('house')} ${L('العودة إلى اللعبة','Back to game')}</button>${RT?((RT.verdict==='no'?`<button class="btn sm pri" data-x="again">${ic('rotate-ccw')} ${L('حاول مرة أخرى','Try again')}</button>`:RT.verdict==='yes'?`<button class="btn sm pri" data-x="next">${RT.k+1>=RT.L.length?L('تم','Done'):L('التالي','Next')}</button>`:'')+(RT.verdict?`<button class="btn sm" data-x="skip">${ic('chevron-right')} ${L('تخطّي','Skip')}</button>`:`<button class="btn sm" data-x="hint">${ic('lightbulb')} ${L('الحل','Solution')}</button><button class="btn sm" data-x="skip">${ic('chevron-right')} ${L('تخطّي','Skip')}</button>`)):''}`});
Object.defineProperty(EX,'on',{get(){return this._on===true},set(v){this._on=!!v;document.body.classList.toggle('x-on',!!v)}});
/* ---------- game view ---------- */
const accOf=c=>{const a=P.acc&&P.acc[c];return a?Math.round(a*10)/10:0};
const nm=c=>c==='w'?(P.hd.White||L('الأبيض','White')):(P.hd.Black||L('الأسود','Black')),rtg=c=>c==='w'?P.hd.WhiteElo:P.hd.BlackElo;
function gameHeader(){const av=(P.meta||{}).av||{},o=outcome();
 const pp=c=>`<div class="pp">${avatar(nm(c),av[c],1,c)}<div><b>${esc(nm(c))}</b><span class="mu">${rtg(c)?esc(rtg(c))+' · ':''}${OLDAN?'—':accOf(c)+'%'}</span></div></div>`;
 $('#gh').innerHTML=pp('w')+`<div class="res2"><span class="rs">${esc(P.hd.Result||'*')}</span><small class="ev" id="ghev"></small><small>${esc(resultText())}</small>${P.open?`<small class="op">${ic('book-open')} ${esc(P.open)}</small>`:''}</div>`+pp('b')+`<div style="order:-1"><button class="btn" data-act="new">${ic('plus')} ${L('تحليل جديد','New analysis')}</button></div>`}
function bestTail(c){
 // The engine's first choice for the position on the board, in the plate of the side to move.
 // One source for it: the same pv the expected-line chips read, so the two cannot disagree.
 if(EX.on||vr||!P||!EV||!EV[cur]||!EV[cur][0])return '';
 const pv=EV[cur][0].pv;if(!pv.length)return '';
 const san=sanOf(cur,pv[0]);if(!san)return '';
 return `<span class="bt">${L('الأفضل','Best')} <b>${fig(san,c)}</b></span>`}
function nameRows(){const av=(P.meta||{}).av||{},tm=flip?'b':'w',row=c=>`${avatar(nm(c),av[c],0,c)}<span>${esc(nm(c))}</span><span class="mu">${rtg(c)?'('+esc(rtg(c))+')':''}</span>${c===tm?bestTail(c):''}`;
 $('#ntop').innerHTML=row(flip?'w':'b');$('#nbot').innerHTML=row(flip?'b':'w');
 // Which side is ahead, on the plates themselves: the screen answers that without reading a number.
 const cp=EV&&EV[cur]&&EV[cur][0]?EV[cur][0].cp:0,wh=cp>=0?'w':'b';
 [['#ntop',flip?'w':'b'],['#nbot',flip?'b':'w']].forEach(([sel,c])=>{const e=$(sel);if(e)e.classList.toggle('lead',Math.abs(cp)>=30&&c===wh)})}
function board(anim){
 if(EX.on){EX.render(anim);return}
 const V=vr,fen=V?V.fens[V.k]:P.fens[cur],end=!V&&cur===P.moves.length?outcome():null,gr=fenGrid(fen);
 const lm=V?V.ms[V.k-1]:cur?P.moves[cur-1]:null,r=!V&&cur?R[cur-1]:null,K=end&&end.w?kingsOf(gr):null;
 drawBoard($('#bd1'),{grid:gr,flip,lm,check:boardStatus(fen).check,an:AN,badge:r&&lm?{sq:lm.to,k:r.k}:null,end:K?{ws:K.w,bs:K.b,w:end.w,k:end.k}:null,arrow:V||!EV[cur][0].pv[0]||cur>=P.moves.length?null:EV[cur][0].pv[0]});
 setEval($('#bw1'),EV[V?V.bi:cur][0].cp,flip);
 if(anim&&lm)animMove($('#bd1'),lm.from,lm.to,flip);
 // The plates, the dock and the spine line up with the board frame exactly, whatever the gauge costs.
 {const fit=()=>{const col=$('#v-game .gm>div'),sl=$('#v-game .bw');
  if(col&&sl){
   // Measure at the stylesheet width first. The plates and the dock are as wide as the board, so
   // their heights follow --bw; reading the leftover with last render's --bw still in place fed that
   // back in, and the board settled 6px short after a resize round trip. Clearing it makes every
   // pass measure the same layout, so the result depends on the window and nothing else.
   col.style.removeProperty('--bw');
   const a=col.getBoundingClientRect(),b=sl.getBoundingClientRect();
   col.style.setProperty('--bwl',(b.left-a.left)+'px');col.style.setProperty('--bww',b.width+'px');
   // The board is the slack absorber: it takes what the column can give after the plates, the dock
   // and the info line, so nothing else on this screen can push the page past the window.
   if(getComputedStyle(col).display==='flex'){
    const cs=getComputedStyle(col);
    // The summary bar is fixed, so the column does not know it is there. It is part of the room
    // the board cannot have: subtract it, or the board grows into the bar and the dock goes under
    // the nav at the window's minimum height.
    const sbe=$('#sbar'),sbr=sbe&&getComputedStyle(sbe).display!=='none'?sbe.getBoundingClientRect().height:0;
    const room=a.height-parseFloat(cs.paddingTop||0)-parseFloat(cs.paddingBottom||0)-sbr;
    let used=0;
    for(const e of col.children){if(e===sl||e.classList.contains('bw'))continue;
     const r=e.getBoundingClientRect();if(!r.height)continue;
     const s2=getComputedStyle(e);used+=r.height+parseFloat(s2.marginTop||0)+parseFloat(s2.marginBottom||0)}
    // The board's own margins take room too; leaving them out made the stack overflow the column.
    {const sb2=getComputedStyle(sl);used+=parseFloat(sb2.marginTop||0)+parseFloat(sb2.marginBottom||0)}
    const gm=$('#v-game .gm'),wide=innerWidth>=961;
    // What the grid can give the board: the window less the panel and the gap. Read from the grid,
    // not from the column this pass resizes, so the answer does not depend on the last answer.
    const avail=gm?Math.round(gm.getBoundingClientRect().width)-432:Math.round(a.width);
    // Narrow: the frame is the board plus 14px, and the rank gutter hangs 17px past it, so the
    // column can only give the board what is left after both. Without that the board fills the
    // column and the digits are drawn outside the clip.
    // 761-960: one column that scrolls, so the column's own height says nothing about the window.
    // Hold the board to the window height as well, or it is sized from the width alone and runs past the nav.
    let hcap=1e9;
    if(!wide&&innerWidth>860){const nv=$('#nav'),sc=document.querySelector('.view.on'),top=a.top+(window.scrollY||0)+(sc?sc.scrollTop:0);
     hcap=innerHeight-(nv&&nv.getBoundingClientRect().top>innerHeight/2?nv.getBoundingClientRect().height:0)-top-parseFloat(cs.paddingTop||0)-parseFloat(cs.paddingBottom||0)-used-2}
    const max=Math.max(220,Math.min(wide?avail:Math.round(a.width)-33,room-used-2,hcap)),bw=Math.floor(max);
    if(Math.abs(bw-b.width)>1)col.style.setProperty('--bw',bw+'px');
    // The board column is exactly as wide as the board, so the header, the plates, the dock and the
    // panel end on the same lines instead of the board floating inside a wider track.
    if(gm){const gh=$('#gh');
     if(wide){gm.style.gridTemplateColumns=bw+'px 404px';if(gh)gh.style.width=(bw+432)+'px'}
     else{gm.style.removeProperty('grid-template-columns');if(gh)gh.style.removeProperty('width')}}}};
  // The panel card and the dock share one bottom edge, whatever the window height.
  {const cardEl=$('#v-game .gm>.card'),ctl=$('#ctl');
   if(cardEl&&ctl){
    if(innerWidth<=860){cardEl.style.removeProperty('max-height')}
    else{const ct=cardEl.getBoundingClientRect(),cb=ctl.getBoundingClientRect();
     cardEl.style.maxHeight=Math.max(240,Math.round(cb.bottom-ct.top))+'px'}}};
  (window.CLUI=window.CLUI||{}).fitBoard=fit;
  if(!window.CLUI.fitOn){window.CLUI.fitOn=1;addEventListener('resize',()=>{try{window.CLUI.fitBoard()}catch(e){}})}}
  fit();requestAnimationFrame(fit)}
 nameRows();graph();chips();hl();renderSbar()}
function renderSbar(){
 // The one line of analysis that belongs on the board screen at a narrow width: who is playing
 // how well, and the verdict on the move you are on. Same sources as the panel, so they cannot
 // disagree with it.
 const e=$('#sbar');if(!e||!P||!R)return;
 const av=(P.meta||{}).av||{},r=cur?R[cur-1]:null;
 e.innerHTML=`<span class="grab"></span>`+
  ['w','b'].map(c=>`<span class="sba">${avatar(nm(c),av[c],0,c)}<b>${OLDAN?'\u2014':accOf(c)+'%'}</b></span>`).join('')+
  (r?`<span class="sbv">${bdg(r.k)}<span>${cln(r.k)}</span></span>`:`<span class="sbv">${L('الوضع الابتدائي','Starting position')}</span>`);
 e.setAttribute('aria-expanded',document.body.classList.contains('sheet-open')?'true':'false');
 e.setAttribute('aria-label',L('لوحة التحليل','Analysis panel'))}
function hl(){$$('#p-mv [data-i],#p-mis [data-i],#fl [data-i]').forEach(b=>b.classList.toggle('on',+b.dataset.i===cur));
 const bx=$('#p-mv'),on=bx&&bx.querySelector('button.on');if(on&&!bx.hidden){const o=on.offsetTop;if(o<bx.scrollTop||o+on.offsetHeight>bx.scrollTop+bx.clientHeight)bx.scrollTop=o-bx.clientHeight/2}}
function chips(){const e=$('#ln');if(EX.on)return;if(!LN){e.innerHTML='';return}
 e.innerHTML=`<div class="lb"><span>${LN.alt?L('الأفضل كان','Best was'):L('الخط المتوقع','Expected line')} — ${L('اضغط على أي حركة','tap any move')}</span><button class="btn sm${vr?'':' on'}" data-var="0">${ic('undo-2')} ${L('اللعبة','Game')}</button></div><div class="ch">${LN.sans.map((s,i)=>`<button class="btn sm${vr&&vr.k===i+1?' on':''}" data-var="${i+1}">${fig(s,LN.cols[i],LN.nums[i])}</button>`).join('')}</div>`}
function setTheme(v){
 document.documentElement.dataset.theme=v;
}
function graph(){
 const N=Math.max(1,EV.length-1);
 // White's winning chances at every position, so the area above the middle line is
 // White's advantage and the area below it is Black's.
 const w=i=>{const l=EV[i]&&EV[i][0];if(!l)return 50;return winPct(l.cp)};
 const M=64,H=128;
 const pts=EV.map((l,i)=>[+(i/N*600).toFixed(1),+(M-(w(i)-50)*1.05).toFixed(1)]);
 const line=pts.map(p=>p[0]+' '+p[1]).join('L');
 const now=pts[Math.max(0,Math.min(pts.length-1,cur))];
 GRN=N;GRPTS=pts;
 const g=$('#gr');
 if(g&&!g._h){g._h=1;const idx=e=>{const r=g.getBoundingClientRect();return Math.round(Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*GRN)};
  g.addEventListener('mousemove',e=>graphHover(idx(e)));
  g.addEventListener('mouseleave',()=>graphHover(-1))}
 // Colours come from the theme tokens rather than being baked in here, so a theme
 // switch repaints the graph with the rest of the screen instead of leaving a fill
 // from the other theme sitting on the card.
 $('#gr').innerHTML=
  `<path d="M0 ${M}L${line}L600 ${M}Z" fill="var(--gr-fill)"/>`+
  `<path d="M0 ${M}H600" stroke="var(--gr-mid)" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>`+
  `<path d="M0 ${M}L${line}" fill="none" stroke="var(--gr-line)" stroke-width="1.7" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`+
  (cur>0?`<line x1="${now[0]}" x2="${now[0]}" y1="0" y2="${H}" stroke="var(--mute)" stroke-width="1" opacity=".35" vector-effect="non-scaling-stroke"/>`:'')+
  `<line id="grhv" x1="0" x2="0" y1="0" y2="${H}" stroke="var(--gr-line)" stroke-width="1" opacity=".7" vector-effect="non-scaling-stroke" style="display:none"/>`+
  `<circle id="grhd" cx="0" cy="${M}" r="4.6" fill="var(--gr-line)" style="display:none"/>`+
  `<circle cx="${now[0]}" cy="${now[1]}" r="7" fill="var(--gr-dot)" stroke="var(--gr-ring)" stroke-width="1.6"/>`+
  swings(pts)}
// ---- the signature: the turning point is an object, not a row in a list ----
// Every swing is marked on the spine; the biggest one is named at rest with the alternative it
// cost, and the same strip carries the control that takes you to that move.
// The one move the screen calls the turning point: the move played was not the best move, the
// position was still alive, and it is ranked by the evaluation it gave away. The card under the
// board and the key-moments list both read from here, so the screen can only ever name one.
function tpCost(i){const r=R[i];if(!r||!r.best||r.best===r.m.uci)return -1;
 const sg=r.m.color==='w'?1:-1,c0=(EV[i]&&EV[i][0]?EV[i][0].cp:0)*sg,c1=(EV[i+1]&&EV[i+1][0]?EV[i+1][0].cp:0)*sg;
 if(wpf(c0)<12)return -1;
 if(c0>=8000||c1<=-8000)return 99;
 return Math.max(0,(c0-c1)/100)}
function tpIndex(min){if(!R||!R.length)return -1;
 const b=R.map((r,i)=>[tpCost(i),i]).sort((a,b)=>b[0]-a[0])[0];
 return b&&b[0]>=(min||1.2)?b[1]:-1}
function swings(pts){
 const at=i=>pts[Math.max(0,Math.min(pts.length-1,i+1))]||[0,64];
 const list=R.map((r,i)=>[tpCost(i),r,i]).filter(x=>x[0]>=0.7).sort((a,b)=>b[0]-a[0]);
 const big=list[0],on=!!big&&big[0]>=1.2,box=document.getElementById('swing'),find=document.getElementById('swfind');
 let marks='';
 for(const [,r,i] of list.slice(0,12)){
  if(on&&r===big[1])continue;
  const p=at(i);
  marks+=`<line class="swl" x1="${p[0]}" x2="${p[0]}" y1="${p[1]}" y2="64" vector-effect="non-scaling-stroke"/>`+
   `<circle class="swm" cx="${p[0]}" cy="${p[1]}" r="4.4"/>`
 }
 if(on){
  const p=at(big[2]);
  marks+=`<rect class="swcol" x="${Math.max(0,p[0]-15)}" y="0" width="30" height="128"/>`+
   `<line class="swl big" x1="${p[0]}" x2="${p[0]}" y1="0" y2="128" vector-effect="non-scaling-stroke"/>`+
   `<circle class="swm big" cx="${p[0]}" cy="${p[1]}" r="7.4"/>`
 }
 const k=document.getElementById('swk'),c=document.getElementById('swc');
 if(k)k.textContent=L('اللحظة الفارقة','Turning point');
 if(c)c.textContent=on?L('خسر','cost')+' '+(big[0]>=99?L('كش مات','mate'):big[0].toFixed(1)):'';
 // The alternative prints its piece letter: at 11px a knight and a queen are the same blob.
 if(find)find.innerHTML=on?`<b class="swmv">${esc(pnum(big[2]))} ${fig(big[1].m.san,big[1].m.color,'')}</b>`+
   `<span class="swb">${L('الأفضل','best')} ${esc(sanOf(big[2],big[1].best))}</span>`:'';
 if(box)box.innerHTML=on?`<button class="btn" data-i="${big[2]+1}">${L('خذني إلى هناك','Take me there')}</button>`
   :`<span class="swn">${L('لا توجد لحظة واحدة قلبت مجرى اللعبة','No single moment turned this game')}</span>`;
 return marks}

// Points of the graph currently on screen, for the hover readout.
let GRPTS=[],GRN=0;
function moveNo(i){return i<=0?L('البداية','start'):Math.ceil(i/2)+(i%2?'.':'…')}
// Reading the graph should not require guessing: hovering shows the position's move and eval,
// and clicking jumps there, the same as clicking a row in the move list.
function graphHover(i){const hv=document.getElementById('grhv'),hd=document.getElementById('grhd'),tip=document.getElementById('grtip');
 if(!hv||!hd||!tip)return;
 if(i<0||!GRPTS.length){hv.style.display='none';hd.style.display='none';tip.hidden=true;return}
 const p=GRPTS[Math.max(0,Math.min(GRPTS.length-1,i))],l=EV[i]&&EV[i][0];
 hv.setAttribute('x1',p[0]);hv.setAttribute('x2',p[0]);hv.style.display='';
 hd.setAttribute('cx',p[0]);hd.setAttribute('cy',p[1]);hd.style.display='';
 if(!l){tip.hidden=true;return}
 const r=document.getElementById('gr').getBoundingClientRect();
 const w=r.width;tip.hidden=false;tip.style.left=Math.max(34,Math.min(w-34,p[0]/600*w))+'px';tip.textContent=moveNo(i)+'  '+evTxt(l.cp)}
function mv(i){if(!P||!R)return;if(EX.on){EX.on=false;RT=null;EX.note=''}clearAN();const o=cur;cur=Math.max(0,Math.min(P.moves.length,i));vr=null;LN=lineInfo();
 if(cur===o+1){snd(P.moves[cur-1]);if(cur===P.moves.length)sndEnd(outcome())}board(cur===o+1);markMove();graph();dockState()}
/* The transport tells the truth about where you are: nothing to go back to at the start,
   nothing to go on to at the end. */
function dockState(){const c=$('#ctl');if(!c)return;const last=P?P.moves.length:0;
 c.querySelectorAll('[data-a]').forEach(b=>{const a=b.dataset.a;
  if(a==='s'||a==='p')b.disabled=cur<=0;
  else if(a==='n'||a==='e')b.disabled=cur>=last})}
/* panels */
function countUp(el,v,dec){const t0=performance.now();(function f(t){const k=Math.min(1,(t-t0)/600),e=1-Math.pow(1-k,3);el.textContent=(v*e).toFixed(dec)+'%';if(k<1)requestAnimationFrame(f)})(t0)}
// An analysis saved by an older build carries numbers the current judging would not
// produce, and a stale accuracy is worse than a slow one: say so and offer the re-run.
function oldNote(){return OLDAN?`<div class="oldn">${ic('history')}<div><b>${L('هذا التحليل قديم','This analysis is older')}</b><p>${L('حُسبت هذه الأرقام بطريقة قديمة. أعد التحليل للحصول على التقييم الحالي.','These numbers were worked out by an older method. Re-analyse to get the current judging.')}</p></div><button class="btn sm pri" data-act="rejudge">${L('أعد التحليل','Re-analyse')}</button></div>`:''}
function renderSum(){
 const cnt=(c,k)=>R.filter(r=>r.m.color===c&&r.k===k).length,av=(P.meta||{}).av||{};
 const top=R.map((r,i)=>[r,i]).filter(x=>x[0].loss>=10).sort((a,b)=>b[0].loss-a[0].loss).slice(0,5);
 // One list, one highlight: the turning point is a row in key moments, not a second claim beside it.
 const tpi=tpIndex(),km=top.map(x=>x[1]);
 if(tpi>=0&&km.indexOf(tpi)<0)km.push(tpi);
 km.sort((a,b)=>a===tpi?-1:b===tpi?1:R[b].loss-R[a].loss);
 // A stale analysis is not a verdict: its numbers are withheld, not shown small or greyed,
 // because the big figure is what the eye takes and "0 blunders" from an old pass reads as one.
 const stale=OLDAN,dash='—';
 // The verdict is the headline: one sentence about what decided the game. The table is reference.
 const turn=R.map((r,i)=>[r,i]).sort((a,b)=>b[0].loss-a[0].loss)[0];
 const verdict='';
 // The classification table: one row per move class, counts for each side, in the order the
 // labels are ranked. Same data the move badges use, so the table and the list cannot disagree.
 const clstab=()=>{const ord=ORDER;
  return `<div class="cls${stale?' stale':''}"><div class="cr hd"><span class="ci"></span><span class="cn"></span><span class="cw">${avatar(nm('w'),av.w,0,'w')}</span><span class="cb">${avatar(nm('b'),av.b,0,'b')}</span></div>`
   +ord.map(k=>`<div class="cr" data-cls="${k}"><span class="ci">${bdg(k)}</span><span class="cn">${cln(k)}</span><span class="cw">${stale?dash:cnt('w',k)}</span><span class="cb">${stale?dash:cnt('b',k)}</span></div>`).join('')+`</div>`};
 const gEl=$('#grw');if(gEl)gEl.remove();const lnEl=$('#ln');if(lnEl)lnEl.remove();
 $('#p-sum').innerHTML=oldNote()+`<div class="acc">${['w','b'].map(c=>`<div${stale?' class="stale"':''}><small>${avatar(nm(c),av[c],0,c)}<span>${esc(nm(c))}</span></small>${stale?`<strong class="na">${dash}</strong><em class="dpth">${L('لم يُقيَّم بعد','not yet rated')}</em>`:`<strong data-acc="${accOf(c)}">0%</strong><em class="dpth">${L('عمق','depth')} ${JUDGE_D||DEPTH}</em>`}</div>`).join('')}</div>
 ${clstab()}${verdict}<div id="lnhost"></div>
 <p class="mu" style="margin:8px 0 0">${stale?L('ستظهر الأرقام بعد إعادة التحليل.','The counts appear once the game is re-analysed.'):L('اضغط على أي تصنيف أو رقم للاعب لترى كل حركاته.','Click a rating or a count to list its moves.')}</p><div id="fl"></div>
 <h3 style="margin-top:16px">${ic('flame')} ${L('أهم اللحظات','Key moments')}</h3>${stale?`<p class="mu">${L('لم يُقيَّم بعد.','Not rated yet.')}</p>`:(km.length?km.map(i=>{const r=R[i],isT=i===tpi;return `<button class="mi btn${isT?' tp':''}" style="width:100%;margin-bottom:6px" data-i="${i+1}"><span class="h">${bdg(r.k)}${fig(r.m.san,r.m.color,pnum(i))}<span class="mu" style="margin-inline-start:auto;font-weight:400">${isT?L('اللحظة الفارقة','Turning point')+' · '+(tpCost(i)>=99?L('كش مات','mate'):tpCost(i).toFixed(1)):''}</span></span>${isT?'':`<span class="alt" dir="rtl">${L('الأفضل','Best')}: ${esc(sanOf(i,r.best))}</span>`}</button>`}).join(''):`<p class="mu">${L('لا توجد أخطاء كبيرة، أداء نظيف.','No big mistakes — a clean game.')}</p>`)}`;
 if(gEl){gEl.hidden=false;const h=$('#grhost2');if(h)h.appendChild(gEl)}
 if(lnEl){lnEl.hidden=false;const h2=$('#lnhost');if(h2)h2.appendChild(lnEl)}
 if(!stale)$$('#p-sum [data-acc]').forEach(e=>countUp(e,+e.dataset.acc,1));flt()}
function flt(){const e=$('#fl');if(!e)return;if(!CF){e.innerHTML='';return}
 const Ls=R.map((r,i)=>[r,i]).filter(([r])=>r.k===CF.k&&(!CF.s||r.m.color===CF.s));
 e.innerHTML=`<h3 style="margin-top:14px">${bdg(CF.k)}${cln(CF.k)} · ${Ls.length}</h3>`+(Ls.length?`<div class="fl">${Ls.map(([r,i])=>`<button class="btn sm" data-i="${i+1}"><span>${fig(r.m.san,r.m.color,pnum(i))}</span>${r.best&&r.best!==r.m.uci?`<small>${L('الأفضل','Best')}: ${fig(sanOf(i,r.best),r.m.color)}</small>`:''}</button>`).join('')}</div>`:`<p class="mu">${L('لا توجد حركات من هذا النوع.','No moves of this type.')}</p>`);hl()}
// EV[].cp is already White-relative (the server reports every score from White's side), so the
// move list shows it as it is. Flipping it by the side to move made every Black move look like
// the opposite of the White move before it.
const cpWhite=i=>{const l=EV[i+1]&&EV[i+1][0];return l?l.cp:0};
function renderMoves(){let m=`<div class="mh"><span></span><span>${esc(nm('w'))}</span><span>${esc(nm('b'))}</span></div><div class="mhs">${L('التقييم من ناحية الأبيض','Eval from White\'s side')}</div>`;
 // The record carries the reason, the moments list stays a short curated list: a move that cost
 // five points or more says why, in the list where the move itself lives.
 const wy=j=>{const r=R[j];if(!r||r.loss<5)return '';return `<div class="wy"><span class="wm">${fig(r.m.san,r.m.color,pnum(j))}</span><span>${esc(why(j)[0])}</span></div>`};
 for(let i=0;i<R.length;i+=2){const c=j=>R[j]?`<button data-i="${j+1}">${fig(R[j].m.san,R[j].m.color)}${bdg(R[j].k)}<em class="ev">${evTxt(cpWhite(j))}</em></button>`:'<span></span>';m+=`<div class="r"><span class="no">${i/2+1}</span>${c(i)}${c(i+1)}</div>${wy(i)}${wy(i+1)}`}
 $('#p-mv').className='mv';$('#p-mv').innerHTML=m;markMove()}
// The move being looked at is the one thing on this screen that must always be obvious.
function markMove(){const box=$('#p-mv');if(!box)return;
 $$('#p-mv button').forEach(b=>b.classList.toggle('on',+b.dataset.i===cur));
 const on=box.querySelector('button.on');if(on&&box.offsetParent)on.scrollIntoView({block:'nearest'})}
function misList(){return R.map((r,i)=>i).filter(i=>R[i].loss>=10&&(MS==='both'||R[i].m.color===MS[0]))}
function renderMis(){const Ls=misList();
 panelEl('mis').innerHTML=`<div class="row" style="justify-content:space-between;margin-bottom:10px"><div class="seg" id="msseg">${[['both',L('كلاهما','Both')],['w',nm('w')],['b',nm('b')]].map(([v,t])=>`<button data-ms="${v}" class="${MS===v||(MS==='both'&&v==='both')?'on':''}">${esc(t)}</button>`).join('')}</div><button class="btn pri sm" data-act="train" ${Ls.length?'':'disabled'}>${ic('target')} ${L('تمرّن عليها','Train on these')}</button></div>
 <div class="ml">${Ls.length?Ls.map(i=>{const r=R[i],m=r.m;return `<div class="mi"><div class="h">${bdg(r.k)}<span>${fig(m.san,m.color,pnum(i))}</span><span class="mu">${esc(nm(m.color))}</span><span class="ls">−${r.loss.toFixed(0)}%</span></div><div class="why">${esc(why(i)[0])}</div><div class="bt"><span class="mu">${L('الأفضل','Best')}:</span>${fig(sanOf(i,r.best),m.color)}<span style="margin-inline-start:auto" class="row"><button class="btn sm" data-i="${i+1}">${ic('search')} ${L('اعرض','Show')}</button><button class="btn sm" data-act="retry1" data-i="${i}">${ic('target')} ${L('جرّب','Try')}</button></span></div></div>`}).join(''):`<div class="empty">${ic('check')}<p>${L('لا توجد أخطاء كبيرة هنا.','No big mistakes here.')}</p></div>`}</div>`}
function renderTools(){panelEl('tl').innerHTML=`<div class="tg">
 <div class="grp"><h4>${L('استكشاف','Explore')}</h4><div class="row"><button class="btn" data-act="explore">${ic('brain')} ${L('ماذا لو لعبت هكذا؟ (جرّب حركاتك)','What if? (try your own moves)')}</button><button class="btn" data-act="tobd">${ic('grid-2x2')} ${L('افتح في محرر الرقعة','Open in board editor')}</button></div></div>
 <div class="grp"><h4>${L('تدريب','Practice')}</h4><div class="row"><button class="btn" data-act="trainw">${ic('target')} ${L('أخطاء','Mistakes of')} ${esc(nm('w'))}</button><button class="btn" data-act="trainb">${ic('target')} ${L('أخطاء','Mistakes of')} ${esc(nm('b'))}</button></div></div>
 <div class="grp"><h4>${L('مشاركة','Share')}</h4><div class="row"><button class="btn" data-act="cpgn">${ic('clipboard-copy')} PGN ${L('بالتعليقات','annotated')}</button><button class="btn" data-act="cfen">${ic('copy')} FEN</button></div></div></div>`}
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('#sbar');if(!b)return;
 document.body.classList.toggle('sheet-open');
 b.setAttribute('aria-expanded',document.body.classList.contains('sheet-open')?'true':'false')});
// The handle is a real button, so the browser gives it Enter and Space. Enter is left to the
// browser; Space is claimed here and turned into the same click, so the one control has one
// behaviour however it is operated.
document.addEventListener('keydown',e=>{
 const b=e.target.closest&&e.target.closest('#sbar');if(!b)return;
 if(e.key!==' '&&e.key!=='Spacebar'&&e.code!=='Space')return;
 e.preventDefault();b.click()});
// The frame rebuild throws its old right column away, so a panel node can be detached while a
// render is in flight. Hold the node, and if it is ever lost, put a fresh one back in the column:
// a render must never throw because of where the frame put it.
const panelEl=k=>{
 const held=window.CLUI&&CLUI.panels&&CLUI.panels[k];
 if(held&&held.isConnected)return held;
 let e=$('#p-'+k);
 if(!e){e=document.createElement('div');e.id='p-'+k;e.hidden=true;(document.querySelector('.fgRight')||document.querySelector('#v-game .gm>.card')||document.body).appendChild(e)}
 if(window.CLUI){CLUI.panels=CLUI.panels||{};CLUI.panels[k]=e}
 return e};
function setTab(n){TAB=n;$$('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===n));
 // In the 4.0 frame the move list is its own always-open card, so it is never hidden; the tab
 // strip in the right column switches the other three panels only.
 ['sum','mv','mis','tl'].forEach(k=>{const p=panelEl(k);if(p)p.hidden=(k!==n)});if(n==='mv')hl()}
function renderGameAll(){gameHeader();renderSum();renderMoves();renderMis();renderTools();setTab(TAB);board()}
/* retry */
function startRetry(list){if(!list.length){toast(L('لا توجد أخطاء للتمرّن عليها','No mistakes to train on'));return}RT={L:list,k:-1,verdict:null};nextRetry()}
function nextRetry(){RT.k++;RT.verdict=null;EX.lock=false;if(RT.k>=RT.L.length){RT=null;EX.on=false;EX.note='';board();toast(L('أكملت كل التمارين','All exercises done'));sfx('ok');return}
 const i=RT.L[RT.k],r=R[i];cur=i;vr=null;flip=r.m.color==='b';EX.start(P.fens[i]);
 EX.note=`<b>${esc(nm(r.m.color))} ${L('لعب','played')} ${fig(r.m.san,r.m.color)}</b> (${cln(r.k)}). ${L('اعثر على الحركة الأفضل!','Find the better move!')}`;EX.render()}
async function retryCheck(m){const i=RT.L[RT.k],r=R[i],u=m.from+m.to+(m.promotion||''),sg=r.m.color==='w'?1:-1,fen=EX.fen,tk=RT.k;
 let ok=u===r.best,loss=0;
 if(!ok){EX.note=`<span class="sp"></span> ${L('يتم تقييم حركتك…','Checking your move…')}`;EX.render();try{await ensureEngine();const A=await an(POOL[0],fen,Math.min(DEPTH,16),900);loss=wpf(EV[i][0].cp*sg)-wpf(A[0].cp*sg);ok=loss<5}catch(e){}}
 if(!RT||RT.k!==tk)return;
 if(ok){sfx('ok');RT.verdict='yes';EX.lock=true;EX.note=`<b class="ok">${ic('check')} ${fig(m.san,m.color)} ${u===r.best?L('هي الأفضل!','is the best move!'):L('حركة جيدة','is a good move')}</b>`;EX.lines=null;EX.render()}
 else{sfx('bad');RT.verdict='no';EX.lock=true;EX.lines=null;EX.note=`<b class="err">${ic('x')} ${fig(m.san,m.color)} ${L('غير كافية','is not enough')} (−${loss.toFixed(0)}%).</b> <span class="mu">${L('حاول مرة أخرى من بداية الوضع.','Try again from the position.')}</span>`;EX.render()}}
function retryAgain(){if(!RT)return;const i=RT.L[RT.k],r=R[i];RT.verdict=null;EX.lock=false;EX.hist=[];EX.fen=EX.fen0;EX.lm=null;EX.sel=null;EX.lines=null;EX.cp=null;EX.status='';
 EX.note=`<b>${esc(nm(r.m.color))} ${L('لعب','played')} ${fig(r.m.san,r.m.color)}</b> (${cln(r.k)}). ${L('اعثر على الحركة الأفضل!','Find the better move!')}`;EX.render();EX.analyze()}
function retryHint(){const i=RT.L[RT.k];EX.note=`${ic('lightbulb')} ${L('الحل','Solution')}: ${fig(sanOf(i,R[i].best),R[i].m.color)}<br><span class="mu">${esc(why(i)[0])}</span>`;EX.render()}
/* export */
function annotated(){const h=P.hd;let s='';for(const k in h)s+=`[${k} "${String(h[k]).replace(/"/g,"'")}"]\n`;s+='\n';const SY={brilliant:'!!',great:'!',inacc:'?!',mistake:'?',blunder:'??'};
 R.forEach((r,i)=>{if(i%2===0)s+=`${i/2+1}. `;const cp=(EV[i+1][0]||{}).cp||0;s+=r.m.san+(SY[r.k]||'')+` {[%eval ${Math.abs(cp)>=9000?(cp>0?'#':'#-')+(1e4-Math.abs(cp)):(cp/100).toFixed(2)}] ${cln(r.k)}${r.loss>=5?'. Best: '+sanOf(i,r.best):''}} `});return s+(h.Result||'*')}
async function copyTxt(t){try{await navigator.clipboard.writeText(t);toast(L('تم النسخ','Copied'))}catch(e){const a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();let ok=false;try{ok=document.execCommand('copy')}catch(_){}a.remove();toast(ok?L('تم النسخ','Copied'):L('تعذّر النسخ — الصق يدويًا','Copy failed — paste it manually'))}}

/* ---------- analyze flow ---------- */
// Two independent 32-bit hashes, not one: a single djb2 value is 32 bits, and two different
// games that happen to share it overwrite each other in the library without a word. 64 bits
// makes that a rounding error instead of something that happens in a blitz session.
const hs=s=>{let a=5381,b=52711;for(const c of s){const k=c.charCodeAt(0);a=((a<<5)+a+k)|0;b=((b<<5)+b+k*31)|0}return(a>>>0).toString(36)+(b>>>0).toString(36)};
function mySide(){const n=[SET.me.c,SET.me.l].filter(Boolean).map(x=>x.toLowerCase()),w=String(P.hd.White||'').toLowerCase(),b=String(P.hd.Black||'').toLowerCase();return n.includes(w)?'w':n.includes(b)?'b':null}
/* The card is as tall as what it has to say, and the page below rides up once when it appears:
   a transition, not a jump, and never a card keeping the height of the block it replaced. */
function pbShow(){const pb=$('#pbw');if(!pb)return;pb.hidden=false;pb.style.overflow='hidden';
 const h=pb.getBoundingClientRect().height;
 if(!pb.animate){pb.style.overflow='';return}
 const a=pb.animate([{height:'0px',paddingTop:'0px',paddingBottom:'0px',opacity:.3},{height:h+'px',opacity:1}],
  {duration:240,easing:'cubic-bezier(.2,.8,.2,1)'});
 a.onfinish=()=>{pb.style.overflow=''}}
function pbHide(){const pb=$('#pbw');if(!pb)return;pb.style.overflow='hidden';
 if(!pb.animate){pb.hidden=true;pb.style.overflow='';return}
 const h=pb.getBoundingClientRect().height;
 const a=pb.animate([{height:h+'px',opacity:1},{height:'0px',paddingTop:'0px',paddingBottom:'0px',opacity:.3}],
  {duration:180,easing:'ease'});
 a.onfinish=()=>{pb.hidden=true;pb.style.overflow=''}}
async function analyzeText(txt,meta){
 if(busy){toast(L('هناك تحليل قيد التشغيل — انتظر أو ألغِه أولًا.','An analysis is already running — wait for it or cancel it first.'));return}const msg=$('#msg'),pb=$('#pbw'),pi=$('#pbi');msg.className='mu';msg.textContent='';
 let p;try{p=parse(txt)}catch(e){msg.className='err';msg.textContent=e.message;return}
 p.meta=meta||{};
 busy=true;ERRS=[];$('#go').disabled=true;impLock(true);pbShow();document.body.classList.add('analysing');
 const tk=ABORT={stop:false},t0=Date.now();
 // The progress card answers the three questions a long wait raises: how far along,
 // what is being worked on right now, and how long is left.
 const prog=(n,tot)=>{
  const el=Math.round((Date.now()-t0)/1000);
  const cur=p.moves[Math.min(n,tot-1)];
  const t=$('#ptitle'),m=$('#pmeta'),mv=$('#anmv'),tm=$('#ptime');
  if(t)t.textContent=L('يتم التحليل','Analyzing');
  if(m)m.textContent=L('نقلة '+(n||1)+' من '+tot,'move '+(n||1)+' of '+tot);
  if(mv)mv.innerHTML=cur?fig(cur.san,cur.color,(Math.floor(Math.min(n,tot-1)/2)+1)+'.'):'';   // pnum() needs a loaded game; this card runs before there is one
  if(tm)tm.textContent=L('مضى '+el+' ث',el+'s elapsed');
  if(msg.textContent)msg.textContent='';   // the card replaces the "starting engine" line
  pi.style.width=(tot?n/tot*100:0)+'%'};
 try{msg.innerHTML=`<span class="sp"></span> ${L('يتم تجهيز المحرك…','Starting engine…')}`;await ensureEngine();
  if(tk.stop)throw CANC();
  const d=KIND==='native'?+$('#dp').value:Math.min(+$('#dp').value,KIND==='asm'?10:18);DEPTH=d;JUDGE_D=0;
  // A budget per position is not a budget per game: at Deep, a 120-move game is 240 positions
  // and would run for over ten minutes. The whole first pass gets a wall clock, and a long game
  // searches each position for less time rather than the analysis being cut off half way.
  const GAME_CAP=240000;
  const mt=KIND==='native'?Math.max(120,Math.min(BUDGET[d]||900,Math.round(GAME_CAP/Math.max(1,p.fens.length)))):0;
  prog(0,p.fens.length);
  let ev=await analyzeAll(p.fens,d,n=>{pi.style.width=(n/p.fens.length*100)+'%';prog(n,p.fens.length)},tk,mt,p.moves);
  if(tk.stop)throw CANC();
  // Second pass. The quick search is good enough to draw an eval bar, but a label is a claim
  // about the move, so every verdict that lands near a boundary, and every candidate for
  // "great", is searched again at a fixed deeper depth before it is shown.
  const deeper=KIND==='native'?Math.min(24,Math.max(20,d+4)):Math.min(20,d+2),VBUD=2500;
  P=p;EV=ev;evaluate();                      // provisional, used only to pick what to re-check
  const flagged=flagForDeep(p,ev,R);
  if(flagged.length){
   const t2=$('#ptitle'),m2=$('#pmeta');
   if(t2)t2.textContent=L('يتم التدقيق','Double-checking');
   JUDGE_D=deeper;
   ev=await verifyMoves(p,ev,deeper,flagged,tk,(n,tot)=>{
    if(m2)m2.textContent=L('نقلة '+n+' من '+tot,'move '+n+' of '+tot);
    pi.style.width=(n/tot*100)+'%'},vBudget(),vCap());
   if(tk.stop)throw CANC()}
  P=p;P.pgn=txt;EV=ev;evaluate();await saveGame(txt);msg.textContent='';OLDAN=false;openGameView()}
 catch(e){
  if(e.code==='aborted'){msg.className='mu';msg.textContent=L('أُلغي التحليل.','Analysis cancelled.')}
  else{msg.className='err';msg.textContent=L('حدث خطأ: ','Error: ')+desc(e)+(ERRS.length?' ['+ERRS.join(' | ')+']':'')}}
 finally{busy=false;$('#go').disabled=false;impLock(false);pbHide();pi.style.width='0';document.body.classList.remove('analysing');if(ABORT===tk)ABORT=null}}
async function cancelAnalysis(){const tk=ABORT;if(!busy||!tk)return;tk.stop=true;
 const msg=$('#msg');msg.className='mu';msg.textContent=L('يتم إيقاف التحليل…','Stopping…');
 try{await api('/api/stop',{method:'POST',body:'{}'})}catch(e){}
 if(KIND!=='native'){WPEND.forEach(no=>{try{no(CANC())}catch(_){}});WPEND.clear();POOL.forEach(w=>{try{w.terminate&&w.terminate()}catch(_){}});POOL=[];KIND=''}}
$('#pstop').addEventListener('click',cancelAnalysis);
async function saveGame(txt){
 const rs=c=>R.filter(r=>r.m.color===c),acc=c=>(P.acc&&P.acc[c])||0,cnt=c=>{const o={};rs(c).forEach(r=>o[r.k]=(o[r.k]||0)+1);return o},ph=c=>{const o=[0,0,0];R.forEach((r,i)=>{if(r.m.color===c&&r.loss>=10)o[i<20?0:i<60?1:2]++});return o};
 const h=P.hd,id=hs(P.moves.map(m=>m.uci).join(' ')+(h.Date||'')+(h.White||'')+(h.Black||''));
 await store.put({id,t:Date.now(),w:h.White||'',b:h.Black||'',we:h.WhiteElo||'',be:h.BlackElo||'',res:h.Result||'',date:h.Date||'',open:P.open||'',pgn:txt.trim(),d:DEPTH,meta:P.meta||{},
  v:4,ev:EV.map(l=>l.map(x=>({cp:x.cp,pv:x.pv.slice(0,6)}))),pm:EV.map(l=>l.played==null?null:l.played),S:{aw:acc('w'),ab:acc('b'),cw:cnt('w'),cb:cnt('b'),pw:ph('w'),pb:ph('b')}});renderRecent()}
function openGameView(){cur=0;vr=null;LN=null;CF=null;EX.on=false;RT=null;EX.note='';const s=mySide();MS=s||'both';flip=s==='b';TAB='sum';route('game');renderGameAll();mv(0)}
async function openEntry(id){const e=DB.games.find(x=>x.id===id);if(!e)return;
 // The library index carries no PGN and no evals, so a game's body is fetched the first time it
 // is opened and kept in memory after that.
 if(!e.pgn&&MODE==='app'){try{const full=await api('/api/game?id='+encodeURIComponent(id));if(!full||!full.pgn)throw new Error('empty');Object.assign(e,full)}catch(x){toast(L('تعذّر جلب اللعبة','Could not load this game'));return}}
 try{P=parse(e.pgn);P.pgn=e.pgn;P.meta=e.meta||{};EV=e.ev;if(e.pm)EV.forEach((l,i)=>{if(l&&e.pm[i]!=null)l.played=e.pm[i]});DEPTH=e.d||DEPTH;evaluate();OLDAN=!(e.v>=4&&e.pm&&e.pm.some(x=>x!=null));openGameView()}catch(x){toast(L('هذه اللعبة لا تُفتح','This game cannot be opened'))}}
/* ---------- home: recent / library cards ---------- */
// Newest first, by the time it was saved, then by the game's own date. The store appends, so
// without this the card you just analysed lands at the bottom of the library.
const byNewest=(a,b)=>(b.t||0)-(a.t||0)||String(b.date||'').localeCompare(String(a.date||''));
const MONTHS=[['يناير','Jan'],['فبراير','Feb'],['مارس','Mar'],['أبريل','Apr'],['مايو','May'],['يونيو','Jun'],
 ['يوليو','Jul'],['أغسطس','Aug'],['سبتمبر','Sep'],['أكتوبر','Oct'],['نوفمبر','Nov'],['ديسمبر','Dec']];
// PGN writes its date as 2026.10.12, which is a database value, not a date. Say the month.
function fmtDate(v){const m=String(v||'').match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})/);if(!m)return v||'';
 const y=+m[1],mo=+m[2],d=+m[3];if(!(mo>=1&&mo<=12&&d>=1&&d<=31))return v||'';const nm=MONTHS[mo-1];
 return L(`${d} ${nm[0]} ${y}`,`${d} ${nm[1]} ${y}`)}
/* A restored game can carry its accuracy as one number (older backups) or as the pair the card
 draws; reading e.S.aw straight threw on the first kind and took the whole library list with it.
 The reader is in stats.js, next to the figures that use it too. */
const cardAcc=CLStats.accuracyOf;
const cardPct=v=>v==null?'—':Math.round(v)+'%';
const entryCard=(e,del)=>`<div class="rcw"><button class="rc" data-open="${esc(e.id)}"><div class="t"><bdi>${esc(e.w)} ${L('ضد','vs')} ${esc(e.b)}</bdi></div><div class="m">${esc([fmtDate(e.date),e.res,e.open].filter(Boolean).join(' · '))}</div><div class="a"><b>${L('أبيض','White')} ${cardPct((cardAcc(e)||[])[0])}</b><b>${L('أسود','Black')} ${cardPct((cardAcc(e)||[])[1])}</b></div></button>${del?`<button class="btn sm ic x2" data-del="${esc(e.id)}" title="${L('حذف','Delete')}">${ic('trash-2')}</button><div class="ovw"><button type="button" class="ov" data-ov="${esc(e.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${L('خيارات','Options')}">${ic('ellipsis')}</button><div class="ovm" role="menu" hidden><button type="button" role="menuitem" data-del="${esc(e.id)}">${ic('trash-2')}${L('حذف','Delete')}</button></div></div>`:''}</div>`;
// One empty state everywhere: icon, headline, one line of why, and the action that fills it.
// The import card is empty until a username is searched: say so instead of leaving a hole.
function renderImportHint(){const g=$('#gl');if(!g||IG.length)return;
 const st=(n,t,d)=>`<div class="st"><i>${n}</i><div><b>${t}</b><br>${d}</div></div>`;
 const a=L('اكتب اسمك','Type your username'),ad=L('نفس الاسم المستخدم على Chess.com أو Lichess، ونحفظه للمرة القادمة.','The one you use on Chess.com or Lichess, kept for next time.');
 const b=L('اختر من آخر ألعابك','Pick from your latest games'),bd=L('نجلب آخر ألعابك العامة دون رفع أي ملف.','We list your recent public games. Nothing to upload.');
 const c=L('Stockfish يحلّل كل حركة','Stockfish rates every move'),cd=L('لترى أفضل حركة، والأخطاء، ودقة كل لاعب.','Best move, the mistakes, and an accuracy score for each player.');
 g.innerHTML='<div class="steps">'+st(1,a,ad)+st(2,b,bd)+st(3,c,cd)+'</div>'}
const emptyBox=(i,title,line,action)=>`<div class="empty"><div class="eic">${ic(i)}</div><b>${title}</b>${line?`<p>${line}</p>`:''}${action||''}</div>`;
function renderRecent(){const a=DB.games.slice().sort(byNewest).slice(0,6);$('#recent').innerHTML=a.length?a.map(e=>entryCard(e)).join(''):emptyBox('history',L('لا توجد تحليلات بعد','No analyses yet'),L('أي لعبة تحللها تُحفظ هنا تلقائيًا وتبقى بعد إغلاق البرنامج.','Every game you analyze is saved here automatically and stays after you close the app.'),`<button class="btn sm" data-empty-pgn="1">${L('الصق PGN','Paste a PGN')}</button>`)}
// The 4.0.0 header carries its own game count. It used to be read once from a selector that
// matches nothing, so it said "0 games" above six rows and never moved after an import.
function syncLibCount(n){const c=document.querySelector('#v-lib .fgHead .c');if(!c)return;
 const en=n+' game'+(n===1?'':'s'), ar=CNTn(n,'لعبة واحدة','لعبتين','# ألعاب','# لعبة');
 c.setAttribute('data-en',en);c.setAttribute('data-ar',ar);c.setAttribute('data-cen',en);c.setAttribute('data-car',ar)}
/* A library of a few thousand games used to draw a card for every one of them on every visit and
 on every keystroke in the search box: 2000 cards, 38,000 elements, 184ms per render here and
 several times that on a slow machine. The list now draws a page of cards and offers the rest. */
let LIBWIN=60,LIBQ='';
// What the library had to do to itself to open (rebuilt list, moved-aside file, unreadable key).
// Silence here reads as "my games are gone", so every one of these says what happened.
const STORE_NOTICE={
 key_unreadable:['البرنامج مش قادر يقرأ مفتاح المكتبة. الألعاب زي ما هي، بس مش هيتحفظ أي تغيير جديد.','The app cannot read the library key. The games are untouched, but nothing new will be saved.'],
 moved_aside:['المكتبة مش قابلة للفك فاتنقلت جانبًا. الألعاب القديمة لسه موجودة على الجهاز.','The library could not be decrypted and was moved aside. The old games are still on this computer.'],
 restored_backup:['اترجعت المكتبة من النسخة الاحتياطية.','The library was restored from its backup.'],
 index_rebuilt:['قائمة المكتبة اتعملت من جديد من الألعاب المحفوظة.','The library list was rebuilt from the saved games.'],
 index_backup:['قائمة المكتبة اترجعت من النسخة الاحتياطية.','The library list was restored from its backup.'],
 index_unreadable:['قائمة المكتبة مش مقروءة.','The library list could not be read.'],
 read_failed:['المكتبة مش مقروءة، فمش هيتحفظ أي تغيير.','The library could not be read, so nothing new will be saved.'],
 settings_unreadable:['الإعدادات مش مقروءة، فرجعت للقيم الافتراضية.','The settings could not be read, so they are back at their defaults.'],
 renamed:n=>CNTn(n,
  'لعبة واحدة كان معرّفها مش صالح واتغيّر.','لعبتين كان معرّفهم مش صالح واتغيّر.',
  '# ألعاب كان معرّفهم مش صالح واتغيّر.','# لعبة كان معرّفهم مش صالح واتغيّر.'),
 partial:n=>CNTn(n,
  'لعبة واحدة مش اتقدرت تنقل للشكل الجديد، والملف القديم زي ما هو.','لعبتين مش اتقدروا ينقلوا للشكل الجديد، والملف القديم زي ما هو.',
  '# ألعاب مش اتقدروا ينقلوا للشكل الجديد، والملف القديم زي ما هو.','# لعبة مش اتقدروا ينقلوا للشكل الجديد، والملف القديم زي ما هو.')};
// A count in the notice has to be said the way the language says it: one, two, 3-10, 11+.
const STORE_EN={renamed:n=>n===1?'1 game had an id this version cannot use and was given a new one.':n+' games had ids this version cannot use and were given new ones.',
 partial:n=>n===1?'1 game could not be moved to the new layout; the old file is untouched.':n+' games could not be moved to the new layout; the old file is untouched.'};
function drawNotice(){const box=$('#libnotice');if(!box)return;
 const n=DB.notice, t=n&&STORE_NOTICE[n.code];
 if(!t){box.hidden=true;box.innerHTML='';return}
 const ar=typeof t==='function'?t(n.n||0):t[0];
 const en=typeof t==='function'?(STORE_EN[n.code]||t)(n.n||0):t[1];
 box.innerHTML=`<svg class="i"><use href="#i-triangle-alert"/></svg><div>${esc(L(ar,en))}</div>`;
 box.hidden=false}
function renderLib(){const q=($('#lsrch').value||'').toLowerCase(),a=DB.games.filter(e=>!q||[e.w,e.b,e.open].join(' ').toLowerCase().includes(q)).sort(byNewest);
 if(q!==LIBQ){LIBQ=q;LIBWIN=60}
 syncLibCount(DB.games.length);
 drawNotice();
 $('#libn').textContent=`(${DB.games.length})`;const lh=$('#libhint');if(lh)lh.textContent=a.length?L(CNTn(a.length,'لعبة واحدة محفوظة · اضغط عليها لفتحها','لعبتان محفوظتان · اضغط على أي منهما لفتحها','# ألعاب محفوظة · اضغط على أي منها لفتحها','# لعبة محفوظة · اضغط على أي منها لفتحها'),`${a.length} saved ${a.length===1?'game':'games'} · click any one to open it again`):'';
 const sr=$('#lsrch');if(sr)sr.parentElement.hidden=!DB.games.length;
 const la=$('#libadd');if(la)la.innerHTML=DB.games.length?`<button class="btn sm" data-nav="home">${ic('plus')} ${L('تحليل جديد','New analysis')}</button>`:'';
 const lg=$('#lib');lg.classList.toggle('isempty',!a.length);
 const qv=($('#lsrch').value||'').trim();
 // One unreadable entry must not blank the list: draw the cards that work and keep the rest.
 const cards=[];for(const e of a.slice(0,LIBWIN)){try{cards.push(entryCard(e,1))}catch(x){ERRS.push('card: '+desc(x))}}
 const left=a.length-cards.length;
 const more=left>0?`<button class="btn sm" data-libmore="1" style="grid-column:1/-1;justify-self:center;margin:10px 0">${L('اعرض '+Math.min(60,left)+' كمان من '+a.length,'Show '+Math.min(60,left)+' more of '+a.length)}</button>`:'';
 lg.innerHTML=cards.length?cards.join('')+more
  :qv?emptyBox('search',L('لا توجد نتائج','No matches'),L(`لا توجد لعبة تطابق «${esc(qv)}».`,'No game matches your search.'),`<button class="btn sm" data-libclear="1">${L('امسح البحث','Clear the search')}</button>`)
  :DB.notice&&DB.writable===false?emptyBox('triangle-alert',L('مش قادرين نقرأ المكتبة','The library could not be read'),L('ألعابك على الجهاز، بس البرنامج مش قادر يوصلها. أي تحليل دلوقتي مش هيتحفظ.','Your games are on this computer, but the app cannot reach them. Anything you analyse now will not be saved.'),'')
  :emptyBox('library',L('المكتبة فارغة','The library is empty'),L('حلّل لعبة وسيُحفظ كل تحليل هنا.','Analyze a game and every analysis is kept here.'),`<button class="btn pri" data-nav="home">${ic('plus')} ${L('تحليل جديد','New analysis')}</button>`);
 const cb=lg.querySelector('[data-libclear]');if(cb)cb.addEventListener('click',()=>{$('#lsrch').value='';renderLib();$('#lsrch').focus()});
 const mb=lg.querySelector('[data-libmore]');if(mb)mb.addEventListener('click',()=>{LIBWIN+=60;renderLib()})}
/* ---------- import (desktop: via local server · self-hosted site: direct from the browser) ---------- */
const hdr=p=>{const o={};String(p).replace(/\[(\w+)\s+"([^"]*)"\]/g,(_,k,v)=>o[k]=v);return o};
const IMPERR={not_found:['اسم المستخدم غير موجود على الموقع.','Username not found on that site.'],blocked:['رفض الموقع الطلب (حظر مؤقت). حاول بعد دقيقة.','The site blocked the request. Try again in a minute.'],rate_limited:['طلبات كثيرة، انتظر دقيقة ثم حاول.','Too many requests — wait a minute and retry.'],timeout:['تأخر الموقع في الرد. حاول مرة أخرى.','The site took too long. Try again.'],network:['لا يوجد اتصال بالإنترنت أو الموقع غير متاح.','No internet connection, or the site is unreachable.'],upstream:['أعاد الموقع خطأ غير متوقع.','The site returned an unexpected error.']};
const impErrBox=c=>emptyBox('triangle-alert',(IMPERR[c]||IMPERR.upstream)[SET.lang==='ar'?0:1]);
let IMPORTER=null,IMPST={page:0,before:0,more:false};
function siteImporter(){if(IMPORTER)return IMPORTER;
 const UP={chesscom:'https://api.chess.com',lichess:'https://lichess.org'};
 const getText=async(url,accept)=>{const ac=new AbortController(),to=setTimeout(()=>ac.abort(),20000);
  try{const r=await fetch(url,{signal:ac.signal,headers:{Accept:accept||'application/json'},credentials:'omit',referrerPolicy:'no-referrer'});
   if(!r.ok){const e=new Error('upstream '+r.status);e.code=r.status===404?'not_found':r.status===403?'blocked':r.status===429?'rate_limited':'upstream';throw e}return r.text()}
  catch(e){if(!e.code)e.code=e.name==='AbortError'?'timeout':'network';throw e}finally{clearTimeout(to)}};
 return IMPORTER=CLIMP.mk({UP,getText,getJSON:async u=>JSON.parse(await getText(u))})}
const fetchImport=(site,user,page,before)=>MODE==='app'?api(`/api/import?site=${site}&user=${encodeURIComponent(user)}${site==='c'?(page?'&page='+page:''):(before?'&before='+before:'')}`):(site==='c'?siteImporter().importChesscom(user,page):siteImporter().importLichess(user,before));
const fetchAccount=(site,user)=>MODE==='app'?api(`/api/account?site=${site}&user=${encodeURIComponent(user)}`):(site==='c'?siteImporter().accountChesscom(user):siteImporter().accountLichess(user));
const analyzedFor=g=>DB.games.find(e=>(g.url&&e.meta&&e.meta.url===g.url)||(!g.url&&e.w===g.w.n&&e.b===g.b.n&&e.date===g.date&&e.res===g.res));
const profileCard=p=>p?`<div class="row" style="padding:10px;background:var(--chip);border-radius:14px">${avatar(p.name,p.avatar,1)}<div><b>${esc(p.name)}</b><div class="mu">${p.rating?esc(p.rating)+' · ':''}${esc(p.country||'')}${p.title?' · '+esc(p.title):''}</div></div></div>`:'';
function gameCard(g,i){const me=g.me,done=analyzedFor(g),pl=(c,p)=>`<div class="pl">${avatar(p.n,p.a,0,c)}<span class="nm"${me===c?' style="color:var(--acc2)"':''}>${esc(p.n)}</span><span class="rt">${esc(p.r||'')}</span>${me===c?`<span class="rt">(${L('أنت','you')})</span>`:''}<span class="pcol" style="background:${c==='w'?'#fff':'#222'}"></span></div>`;
 const rc=!me||g.res==='1/2-1/2'||g.res==='*'?'':(g.res==='1-0')===(me==='w')?'w':'l';
 return `<div class="gc"><div>${pl('w',g.w)}${pl('b',g.b)}</div><div><span class="res ${rc}">${esc(g.res)}</span></div><div class="meta"><span>${g.tc?ic('clock')+' '+esc(g.tc)+' '+esc(g.cls||''):''}</span><span>${esc(g.date||'')}</span><span>${esc(g.open||'')}</span>${done?`<button class="btn sm" style="margin-inline-start:auto" data-open="${esc(done.id)}">${ic('check')} ${L('افتح التحليل','Open analysis')}</button>`:`<button class="btn pri sm" style="margin-inline-start:auto" data-ig="${i}">${ic('zap')} ${L('حلّل','Analyze')}</button>`}</div></div>`}
/* A big account brings back 1500 games in one go, and every card is two avatars and a row of
 facts: 341ms and 38,000 elements here, several times that on a slow machine. The list draws a
 page of them and offers the rest, the same way the library does. */
let IMPWIN=40;
function renderGames(head){
 const shown=IG.slice(0,IMPWIN),left=IG.length-shown.length;
 $('#gl').innerHTML=(head?`<p class="mu" style="margin:0">${head}</p>`:'')+shown.map(gameCard).join('')
  +(left>0?`<button class="btn" data-impmore="1">${L('اعرض '+Math.min(40,left)+' كمان من '+IG.length,'Show '+Math.min(40,left)+' more of '+IG.length)}</button>`:'')
  +(IMPST.more?`<button class="btn" id="imore">${ic('history')} ${L('ألعاب أقدم','Load older games')}</button>`:'')}
async function doImport(more){
 const u=$('#iuser').value.trim(),box=$('#gl'),pf=$('#iprof');
 if(!/^[A-Za-z0-9_-]{2,40}$/.test(u)){box.innerHTML=emptyBox('triangle-alert',L('اسم المستخدم غير صالح','Invalid username'));return}
 if(!CAN_IMPORT){box.innerHTML=emptyBox('shield-check',L('الاستيراد بالاسم غير متاح في نسخة claude.ai (المتصفح هنا ممنوع من الاتصال بمواقع أخرى). استخدم نسخة الكمبيوتر أو نسخة الموقع، أو الصق ملف PGN يحتوي على عدة ألعاب.','Import by username is not available inside claude.ai (the browser sandbox blocks other sites). Use the desktop app or the self-hosted site, or paste a PGN file with many games.'));return}
 const page=more?IMPST.page+1:0,before=more?IMPST.before:0;
 if(!more){IG=[];IMPWIN=40;pf.innerHTML='';box.innerHTML='<div class="empty"><span class="sp"></span></div>'}else $('#imore')&&($('#imore').disabled=true);
 $('#igo').disabled=true;
 try{const j=await fetchImport(ISITE,u,page,before);
  IG=more?IG.concat(j.games||[]):(j.games||[]);IMPST={page,before:IG.length?Math.min(...IG.map(g=>g.t||Infinity)):0,more:!!j.more};
  SET.me[ISITE]=u.toLowerCase();SET.prof={...(SET.prof||{}),[ISITE]:j.profile};
  SET.recent={...(SET.recent||{}),[ISITE]:IG.slice(0,150).map(g=>({res:g.res,me:g.me,date:g.date}))};store.set();renderMe();
  pf.innerHTML=profileCard(j.profile);
  if(IG.length)renderGames();else box.innerHTML=emptyBox('search',L('لم يتم العثور على ألعاب.','No games found.'))}
 catch(e){if(!more)box.innerHTML=impErrBox(e.code);else toast((IMPERR[e.code]||IMPERR.upstream)[SET.lang==='ar'?0:1])}
 $('#igo').disabled=false}
/* many games in one PGN (Chess.com "Download games", Lichess export…) */
const splitPgn=t=>String(t).replace(/\r/g,'').trim().split(/\n\s*(?=\[Event )/).filter(x=>/\[White /.test(x));
function cardFromPgn(p){const h=hdr(p),names=[SET.me.c,SET.me.l].filter(Boolean).map(x=>x.toLowerCase()),w=String(h.White||'').toLowerCase(),b=String(h.Black||'').toLowerCase();
 return{pgn:p,w:{n:h.White||'?',r:h.WhiteElo||'',a:''},b:{n:h.Black||'?',r:h.BlackElo||'',a:''},res:h.Result||'*',date:(h.Date||'').replace(/\./g,'-'),tc:h.TimeControl?CLIMP.fmtTC(h.TimeControl):'',cls:'',open:h.Opening||'',url:h.Link||'',me:names.includes(w)?'w':names.includes(b)?'b':null}}
function showPgnGames(list){IG=list.map(cardFromPgn);IMPST={more:false};renderGames(L(CNTn(IG.length,'وجدت لعبة واحدة — اختر اللعبة التي تريد تحليلها','وجدت لعبتين — اختر اللعبة التي تريد تحليلها','وجدت # ألعاب — اختر اللعبة التي تريد تحليلها','وجدت # لعبة — اختر اللعبة التي تريد تحليلها'),`Found ${IG.length} game${IG.length===1?'':'s'} — pick ${IG.length===1?'it':'the one'} to analyze`));$('#gl').scrollIntoView({behavior:'smooth',block:'center'})}
function renderMe(){const p=SET.prof&&(SET.prof.c||SET.prof.l),el=$('#me');if(!p){el.hidden=true;return}el.hidden=false;el.innerHTML=avatar(p.name,p.avatar)+`<span>${esc(p.name)}</span>`}
/* ---------- stats ---------- */
const WDLB=(w,d,l)=>{const t=(w+d+l)||1;return `<div class="wdl"><i style="width:${w/t*100}%;background:#5d8a2e"></i><i style="width:${d/t*100}%;background:#8b8f96"></i><i style="width:${l/t*100}%;background:#ca3431"></i></div>`};
const SITEN={c:'Chess.com',l:'Lichess'};
async function refreshAcct(site,force){const u=SET.me[site];if(!u||!CAN_IMPORT)return;const A=SET.acct[site];if(!force&&A&&A.u===u&&Date.now()-A.t<6e5)return;
 try{const j=await fetchAccount(site,u);
  // The avatar is a base64 data URL and can be 120k characters on its own. Keeping a copy in
  // both SET.acct and SET.prof spent most of the settings budget twice over and made saves fail.
  const prof=j.profile||{},AV=prof.avatar,rest={...prof};delete rest.avatar;
  SET.acct[site]={u,t:Date.now(),profile:rest,stats:j.stats};
  if(AV&&SET.prof)SET.prof[site]={...(SET.prof[site]||{}),...rest,avatar:AV};
  store.set();renderMe();if(VIEW==='stats')renderStats(true)}catch(e){if(VIEW==='stats')toast((IMPERR[e.code]||IMPERR.upstream)[SET.lang==='ar'?0:1])}}
// The API keys the time controls by their English names. They are names a player reads, so they
// are said in the language the rest of the screen is in, not printed raw.
const MODEN={bullet:['بوليت','Bullet'],blitz:['بليتز','Blitz'],rapid:['رابيد','Rapid'],classical:['كلاسيك','Classical'],daily:['يومي','Daily']};
const modeL=k=>{const m=MODEN[k];return m?L(m[0],m[1]):k};
function acctCard(site){const u=SET.me[site],A=SET.acct[site],R2=(SET.recent||{})[site]||[];
 const head=`<div class="row" style="margin-bottom:14px;gap:14px"><div class="row">${avatar((A&&A.profile&&A.profile.name)||u,(SET.prof&&SET.prof[site]&&SET.prof[site].avatar)||null,1)}<div><b>${esc((A&&A.profile&&A.profile.name)||u)}</b><div class="mu">${SITEN[site]}${A&&A.profile&&A.profile.country?' · '+esc(A.profile.country):''}</div></div></div>${CAN_IMPORT?`<button class="btn sm" data-sync="${site}">${ic('refresh-cw')} ${L('تحديث','Refresh')}</button>`:''}</div>`;
 if(!CAN_IMPORT)return {head,left:`<p class="mu">${L('إحصائيات الحساب الكاملة متاحة في نسخة الكمبيوتر ونسخة الموقع.','Full account statistics are available in the desktop app and the self-hosted site.')}</p>`,right:''};
 if(!A||A.u!==u)return {head,left:`<div class="empty"><span class="sp"></span></div>`,right:''};
 const T=A.stats.total,tot=T.w+T.d+T.l,modes=Object.entries(A.stats.modes);
 const rtiles=modes.map(([k,m])=>`<div><strong>${esc(m.rating||'—')}</strong><span class="mu">${L('تصنيف '+modeL(k),modeL(k)+' rating')}</span></div>`).join('');
 const figs=`<div class="st4 k3">${rtiles}<div><strong>${T.games}</strong><span class="mu">${L('ألعاب مصنّفة','Rated games')} · ${SITEN[site]}</span></div><div><strong>${tot?Math.round(T.w/tot*100)+'%':'—'}</strong><span class="mu">${L('نسبة الفوز','Win rate')}</span></div></div>`;
 const wdl=tot?`<div class="wdls"><p class="mu" style="font-size:12px;margin:0 0 6px">${L('حصيلة ألعابك المصنّفة على '+SITEN[site]+'.','Your rated '+SITEN[site]+' results.')}</p><div class="wdlrow"><span><i style="background:#5d8a2e"></i><b>${T.w}</b> ${L('فوز','won')}</span><span><i style="background:#8b8f96"></i><b>${T.d}</b> ${L('تعادل','drawn')}</span><span><i style="background:#ca3431"></i><b>${T.l}</b> ${L('خسارة','lost')}</span></div>${WDLB(T.w,T.d,T.l)}</div>`:'';
 let rec='';if(R2.length){let w=0,d=0,l=0;R2.forEach(g=>{if(!g.me||g.res==='*')return;if(g.res==='1/2-1/2')d++;else if((g.res==='1-0')===(g.me==='w'))w++;else l++});const nt=(w+d+l)||1,row=(c,lb,col)=>`<span class="k"><i style="background:${col}"></i>${lb}</span><b>${c}</b><span class="bar"><i style="width:${c/nt*100}%;background:${col}"></i></span>`;
 rec=`<div class="blk recb"><h4>${L('آخر الألعاب المستوردة','Your last import')} (${w+d+l})</h4><div class="imr">${row(w,L('فوز','won'),'#5d8a2e')}${row(d,L('تعادل','drawn'),'#8b8f96')}${row(l,L('خسارة','lost'),'#ca3431')}</div><p class="mu" style="font-size:12px;margin:0">${L('هذه الألعاب هي آخر ما تم سحبه، وليست إجمالي حسابك.','These are the games you pulled in last time, not your whole account.')}</p></div>`}
 return {head,left:figs+wdl+rec,right:''}}
function renderStats(quiet){
 const names=[SET.me.c,SET.me.l].filter(Boolean).map(x=>x.toLowerCase()),el=$('#stc'),head=`<h3>${ic('chart-column')} ${L('إحصائياتي','My statistics')}</h3>`;
 if(!names.length){el.innerHTML=head+emptyBox('user',L('لا توجد إحصائيات بعد','No statistics yet'),L('اكتب اسمك في Chess.com أو Lichess من الإعدادات، أو استورد ألعابك، لتظهر إحصائياتك هنا.','Set your Chess.com or Lichess username in Settings, or import your games, and your statistics appear here.'),`<button class="btn pri" data-nav="set">${ic('settings')} ${L('الإعدادات','Settings')}</button>`);return}
 let L2='',R3='';for(const s of ['c','l'])if(SET.me[s]){const p=acctCard(s);L2+=p.head+p.left;R3+=p.right;if(!quiet)refreshAcct(s)}
 const G=DB.games.filter(e=>names.includes(String(e.w).toLowerCase())||names.includes(String(e.b).toLowerCase()));
 let an=`<h4>${L('الألعاب التي حللتها في <span class="br">ChessLens</span>','Games you analyzed in <span class="br">ChessLens</span>')} <span class="mu">(${G.length})</span></h4>`;
 if(!G.length)an+=`<div class="anempty"><div class="ghostrow"><div><strong>—</strong><span>${L('الدقة','Accuracy')}</span></div><div><strong>—</strong><span>${L('الأخطاء','Mistakes')}</span></div><div><strong>—</strong><span>${L('أعمق توقع','Deepest line')}</span></div></div><p class="mu">${L('هذه الإحصائيات تشمل فقط الألعاب التي حللتها هنا. حلّل ألعابك لتظهر دقتك وأخطاؤك.','These statistics only cover the games you analyzed here. Analyze your games to see accuracy and mistakes.')}</p><button class="btn pri" data-nav="lib">${ic('library')} ${L('اختر لعبة من المكتبة','Pick a game from your library')}</button></div>`;
 else{const S=CLStats.statsFrom(G,names,L('بدون افتتاحية','No opening'));
  const W=S.W,Dr=S.Dr,Lo=S.Lo,acc=S.avgAcc*S.n,bm=S.bigPerGame*S.n,ph=S.phase,op=S.openings,tr=S.trend,n=S.n||1,tp=S.phaseTotal;
  const pts=tr.slice(-20).map((v,i,a)=>`${a.length>1?i/(a.length-1)*280:140},${50-v*.5}`).join(' ');
  an+=`<div class="st4 k2"><div><strong>${(acc/n).toFixed(0)}%</strong><span class="mu">${L('متوسط الدقة','Avg accuracy')}</span></div><div><strong>${(bm/n).toFixed(1)}</strong><span class="mu">${L('أخطاء كبيرة/لعبة','Big mistakes/game')}</span></div></div><div class="wdlrow"><span><i style="background:#5d8a2e"></i><b>${W}</b> ${L('فوز','won')}</span><span><i style="background:#8b8f96"></i><b>${Dr}</b> ${L('تعادل','drawn')}</span><span><i style="background:#ca3431"></i><b>${Lo}</b> ${L('خسارة','lost')}</span></div>${WDLB(W,Dr,Lo)}
  <h4>${L('اتجاه الدقة','Accuracy trend')}</h4>${tr.length<2?`<p class="mu" style="margin:0">${L('حلّل لعبة أخرى لترى اتجاهك.','Analyse one more game to see your trend.')}</p>`:`<svg viewBox="0 0 280 50" style="width:100%;height:80px;background:var(--chip);border-radius:12px"><polyline points="${pts}" fill="none" stroke="#7fb13c" stroke-width="2"/>${tr.slice(-20).map((v,i,a)=>`<circle cx="${a.length>1?i/(a.length-1)*280:140}" cy="${50-v*.5}" r="2.4" fill="#7fb13c"/>`).join('')}</svg>`}
  <div class="grid2" style="margin-top:14px"><div><h4>${L('أخطاؤك حسب المرحلة','Mistakes by phase')}</h4><table><tr class="th"><td>${L('المرحلة','Phase')}</td><td class="n">${L('لكل لعبة','Per game')}</td><td class="n">${L('الحصة','Share')}</td></tr>${[[L('الافتتاح','Opening'),0],[L('الوسط','Middlegame'),1],[L('النهاية','Endgame'),2]].map(([t,i])=>`<tr><td>${t}</td><td class="n">${(ph[i]/n).toFixed(1)}</td><td class="n">${Math.round(ph[i]/tp*100)}%</td></tr>`).join('')}</table></div>
  <div><h4>${L('افتتاحياتك','Your openings')}</h4><table><tr class="th"><td>${L('الافتتاحية','Opening')}</td><td class="n">${L('ألعاب','Games')}</td><td class="n">${L('النتيجة','Score')}</td></tr>${Object.entries(op).sort((a,b)=>b[1].n-a[1].n).slice(0,8).map(([k,o])=>`<tr><td>${esc(k)}</td><td class="n">${o.n}</td><td class="n">${Math.round(o.s/o.n*100)}%</td></tr>`).join('')}</table></div></div>`}
 an=`<div class="blk anb">${an}</div>`
 el.innerHTML=head+`<div class="st2"><div class="col">${L2}</div><div class="col">${R3}${an}</div></div>`;fitTiles();if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTiles)}
/* linked-account tiles: a value that is wider than its tile shrinks to fit; values that already fit keep the full type scale */
function fitTiles(){const T=[...document.querySelectorAll('#stc .st4.k3>div>strong')];if(!T.length)return;
 T.forEach(e=>{e.style.fontSize='';e.style.whiteSpace='nowrap'});
 /* one size for the whole set, taken from the widest value, so the tiles read as one system */
 let sh=1e9;T.forEach(e=>{const cw=e.clientWidth,sw=e.scrollWidth,f=parseFloat(getComputedStyle(e).fontSize);if(cw>0&&sw>cw)sh=Math.min(sh,Math.floor(f*cw/sw*10-1)/10)});
 if(sh<1e9)T.forEach(e=>{e.style.fontSize=sh+'px'});
 /* safety net: a value still wider than its tile at the shared size shrinks alone rather than crops */
 T.forEach(e=>{const cw=e.clientWidth,sw=e.scrollWidth;if(cw>0&&sw>cw){const f=parseFloat(getComputedStyle(e).fontSize);e.style.fontSize=Math.floor(f*cw/sw*10-1)/10+'px'}})}
(function(){let w=0;const t=()=>{const c=document.getElementById('stc');if(!c)return;const n=c.clientWidth;if(n!==w){w=n;fitTiles()}};if(window.ResizeObserver){const ro=new ResizeObserver(t);const g=()=>{const c=document.getElementById('stc');c?ro.observe(c):setTimeout(g,500)};g()}else addEventListener('resize',fitTiles)})();
/* ---------- settings ---------- */
function renderSet(){const sg=(k,items)=>`<div class="seg">${items.map(([v,t])=>`<button data-set="${k}:${v}" class="${String(SET[k])===v?'on':''}">${t}</button>`).join('')}</div>`;
 const row=(t,sm,ctl)=>`<div class="it"><div class="lb"><b>${t}</b>${sm?`<small>${sm}</small>`:''}</div><div class="ct">${ctl||''}</div></div>`;
 $('#setc').innerHTML=`
 <div class="phead"><h2>${L('الإعدادات','Settings')}</h2><p class="mu">${L('كل ما يخص التطبيق في مكان واحد، والتغييرات تُحفظ فورًا.','Everything about the app in one place. Changes save as you make them.')}</p></div>

 <div class="sgrp"><h4>${L('اللغة والمظهر','Language and look')}</h4>
  ${row(L('اللغة','Language'),L('العربية: الواجهة بالعربية والشطرنج (القطع والحركات والتصنيفات) بالإنجليزية.','Arabic: UI in Arabic, chess terms (pieces, moves, ratings) stay English.'),sg('lang',[['ar','العربية'],['en','English']]))}
  ${row(L('المظهر','Theme'),'',sg('theme',[['auto',L('تلقائي','Auto')],['dark',L('داكن','Dark')],['light',L('فاتح','Light')]]))}
  ${row(L('لون الرقعة','Board colors'),'',sg('board',[['green',L('أخضر','Green')],['brown',L('بني','Brown')],['blue',L('أزرق','Blue')],['slate',L('رمادي','Slate')]]))}
 </div>

 <div class="sgrp"><h4>${L('الصوت','Sound')}</h4>
  ${row(L('الصوت','Sound'),L('مستوى صوت الحركات والتنبيهات.','Level for move sounds and alerts.'),`<div class="row"><button class="swx" role="switch" aria-checked="${SET.snd?'true':'false'}" aria-label="${L('الصوت','Sound')}" data-set="snd:${SET.snd?0:1}"><span class="kn"></span></button><input type="range" min="0" max="1" step=".05" value="${SET.vol}" id="vol" style="--v:${Math.round(SET.vol*100)}%" aria-label="${L('مستوى الصوت','Volume')}"><span class="vpct" id="volpct">${Math.round(SET.vol*100)}%</span></div>`)}
 </div>

 <div class="sgrp"><h4>${L('حساباتي','My accounts')}</h4>
  ${row(L('اسمك على المواقع','Your usernames'),L('يستخدمها التطبيق لمعرفة ألعابك وإحصائياتك.','Used to find your side in games and build your statistics.'),`<div class="row"><div class="fin"><span>Chess.com</span><input id="sme-c" placeholder="username" value="${esc(SET.me.c)}" maxlength="40"></div><div class="fin"><span>Lichess</span><input id="sme-l" placeholder="username" value="${esc(SET.me.l)}" maxlength="40"></div><button class="btn pri" data-set="acc:1">${ic('check')} ${L('حفظ','Save')}</button></div>`)}
 </div>

 <div class="sgrp"><h4>${L('بياناتك','Your data')}</h4>
  ${row(L('نسخة احتياطية واسترجاع','Backup and restore'),`${L(CNTn(DB.games.length,'لعبة واحدة محفوظة','لعبتان محفوظتان','# ألعاب محفوظة','# لعبة محفوظة'),DB.games.length+' saved game'+(DB.games.length===1?'':'s'))} · ${MODE==='app'?(SECURE?L('متشفّرة على جهازك','encrypted on this device'):L('محفوظة في ملف على الجهاز دون تشفير (لا توجد خزنة مفاتيح في هذا النظام)','stored in a file on this device, unencrypted (this system has no OS keychain)')):L('محفوظة في المتصفح','stored in this browser')}`,`<div class="row"><button class="btn" data-set="export:1">${ic('download')} ${L('نسخة احتياطية','Backup')}</button><button class="btn" data-set="restore:1">${ic('upload')} ${L('استرجاع','Restore')}</button><input type="file" id="rfile" accept=".json,application/json" hidden></div>`)}
 </div>

 <div class="sgrp dz"><h4>${L('حذف البيانات','Delete data')}</h4>
  ${row(L('مسح كل الألعاب','Delete all games'),L('يحذف كل لعبة وكل تحليل محفوظ على هذا الجهاز. لا يمكن التراجع.','Removes every game and analysis stored on this device. This cannot be undone.'),`<div class="row"><button class="btn" data-set="wipe:1" style="color:var(--danger)">${ic('trash-2')} ${L('مسح كل الألعاب','Delete all games')}</button></div>`)}
 </div>

 <div class="sgrp"><h4>${L('اختصارات لوحة المفاتيح','Keyboard shortcuts')}</h4>
  <div class="it solo"><div class="kbs">${[
    ['\u2190 / \u2192', L('الحركة السابقة / التالية','Previous / next move')],
    ['Home / End', L('أول حركة / آخر حركة','First / last move')],
    ['F', L('اقلب الرقعة','Flip the board')],
    ['Ctrl+O', L('افتح ملف PGN','Open a PGN file')],
    ['Ctrl+V', L('الصق PGN','Paste a PGN')],
    ['Ctrl+F', L('بحث المكتبة','Search the library')],
    ['Esc', L('إلغاء التحليل','Cancel the analysis')]
  ].map(([k,d])=>`<div class="kb"><kbd>${k}</kbd><span>${d}</span></div>`).join('')}<p class="mu kbn">${L('على ماك استخدم Cmd بدلًا من Ctrl.','On macOS use Cmd instead of Ctrl.')}</p></div></div>
 </div>

 <div class="sgrp"><h4>${L('الاعتمادات','Credits')}</h4>
  <div class="it solo"><div class="lb"><small>${esc(ENGT||'—')}<br>Stockfish (GPLv3) · chess.js (BSD) · Staunty pieces by sadsnake1 (CC BY-NC-SA 4.0) · Lichess openings (CC0) · Lucide icons (ISC) · Cairo &amp; Press Start 2P (OFL)<br>${L('غير تابع لـ Chess.com أو Lichess.','Not affiliated with Chess.com or Lichess.')}</small></div></div>
 </div>

 <div class="sgrp" id="aboutgrp"><h4>${L('عن التطبيق','About')}</h4></div>`;
 const rf=$('#rfile');if(rf)rf.addEventListener('change',restoreBackup);
 // renderSet rewrites the whole card, so the About block (and the signature inside it) has to
 // be put back every time or it disappears after any settings change.
 renderSetAbout()}
/* restore a backup made with the Backup button: keep every game that has an id, a PGN and evaluations */
async function restoreBackup(e){const f=e.target.files[0];e.target.value='';
 // A 2000-game backup is about 50MB, and the limit used to be 20MB: a user with a big library
 // could not restore their own backup. The file is read once either way; what changed is that it
 // is sent in batches instead of one request, so nothing has to hold it twice.
 if(!f||f.size>1.5e8){toast(L('الملف كبير جدًا','That file is too large'));return}
 let arr;try{arr=JSON.parse(await f.text())}catch(x){toast(L('الملف ليس نسخة احتياطية صالحة','Not a valid ChessLens backup'));return}
 if(!Array.isArray(arr)){toast(L('الملف ليس نسخة احتياطية صالحة','Not a valid ChessLens backup'));return}
 let n=0,skipped=0,failed=0;const want=new Set();
 const good=arr.filter(g=>{if(!backupGameOk(g)){skipped++;return false}return true});
 // Batches of 100: one request per game was far too many, and one request for a 50MB file is a
 // spike. A batch that fails falls back to game-by-game so one bad entry cannot cost the rest.
 const BATCH=100;
 for(let i=0;i<good.length;i+=BATCH){const part=good.slice(i,i+BATCH);
  try{await store.putMany(part);part.forEach(g=>want.add(g.id));n+=part.length}
  catch(x){for(const g of part){try{await store.put(g);want.add(g.id);n++}catch(y){failed++}}}}
 renderRecent();if(VIEW==='set')renderSet();if(VIEW==='lib')renderLib();
 // Report what is actually in the library, not how many writes returned 200: the two were
 // different numbers, and the message said the bigger one.
 const kept=DB.games.filter(g=>want.has(g.id)).length;
 const bad=skipped+failed+(n-kept);
 if(!n)toast(L('لا توجد ألعاب صالحة في الملف','No valid games in that file'));
 else if(bad)toast(L(`تم استرجاع ${GAMES(kept)} من ${GAMES(arr.length)}، وتعذّر استرجاع ${GAMES(bad)}.`,'Restored '+kept+' of '+arr.length+', skipped '+bad));
 else toast(L(`تم استرجاع ${GAMES(kept)}.`,'Restored '+kept+' game'+(kept===1?'':'s')))}
/* A backup entry is only accepted if the app can render it: an id, a PGN, a numeric accuracy,
   and one evaluation per position (a short ev array makes the board throw when you open it). */
function backupGameOk(g){
 if(!g||typeof g.id!=='string'||!/^[a-z0-9]{1,16}$/.test(g.id))return false;
 if(typeof g.pgn!=='string'||!g.pgn.length||g.pgn.length>300000)return false;
 const acc=g.S,accOk=typeof acc==='number'?isFinite(acc):!!(acc&&typeof acc==='object'&&isFinite(acc.aw)&&isFinite(acc.ab));
 if(!accOk)return false;
 if(!Array.isArray(g.ev)||g.ev.length<2||g.ev.length>1000)return false;
 if(!g.ev.every(a=>Array.isArray(a)&&a.length&&a[0]&&typeof a[0].cp==='number'))return false;
 try{const c=new Chess();if(!c.load_pgn(g.pgn,{sloppy:true}))return false;return g.ev.length===c.history().length+1}catch(e){return false}
}
async function exportBackup(){
 let games,skipped=0;
 try{const ex=await store.exportAll();games=ex.games;skipped=ex.skipped||0}catch(e){toast(L('تعذّر تجهيز النسخة الاحتياطية','Could not build the backup'));return}
 const t=JSON.stringify(games);
 try{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'application/json'}));a.download='chesslens-backup.json';a.click();
  // A backup that quietly leaves games out is worse than one that says so.
  toast(L(`تحتوي النسخة الاحتياطية على ${CNTn(games.length,'لعبة واحدة مع تحليلها','لعبتين مع تحليلهما','# ألعاب مع تحليلها','# لعبة مع تحليلها')}.`+(skipped?` تعذّر قراءة ${CNTn(skipped,'لعبة واحدة','لعبتين','# ألعاب','# لعبة')} فلم تُضَف.`:''),
    'Backup has '+games.length+' game'+(games.length===1?'':'s')+' with '+(games.length===1?'its':'their')+' analysis.'+(skipped?' '+skipped+' could not be read and are not in it.':'')))}
 catch(x){copyTxt(t)}}
/* ---------- board editor ---------- */
const BV={mode:'edit',grid:fenGrid(START),turn:'w',ep:'-',pal:null,flip:false,sel:null,err:'',hist:[],fut:[]};
const EB=new Explorer({bd:'#bd2',wrap:'#bw2',lines:'#ln2',noAct:true,flip:()=>BV.flip,btns:x=>`<button class="btn sm" data-b="edit">${ic('eraser')} ${L('تعديل الوضع','Edit position')}</button>`});
const SIGN_EL=$('#sign');   // keep a reference: rewriting the settings card detaches it
function renderSetAbout(){
 const host=$('#aboutgrp')||$('#setc');if(!host)return;
 const sign=$('#sign')||SIGN_EL;if(!sign)return;
 if(!$('#about')){const d=document.createElement('div');d.className='it about';d.id='about';
  d.innerHTML=`<label>${L('الإصدار','Version')}<small>ChessLens ${VERSION}</small></label><div id="aboutsign"></div>`;
  host.appendChild(d)}
 const slot=$('#aboutsign');if(slot&&!slot.contains(sign)){sign.hidden=false;slot.appendChild(sign)}
}
/* An edit is a step like a move is: the dock can walk it back and forward. */
function bdSnap(){BV.fut=[];BV.hist.push({g:Object.assign({},BV.grid),t:BV.turn,e:BV.ep});if(BV.hist.length>200)BV.hist.shift()}
function bdUndo(isUndo){
 const st=isUndo?BV.hist.pop():BV.fut.pop();if(!st)return;
 (isUndo?BV.fut:BV.hist).push({g:Object.assign({},BV.grid),t:BV.turn,e:BV.ep});
 BV.grid=Object.assign({},st.g);BV.turn=st.t;BV.ep=st.e;BV.sel=null;BV.err='';BV.pal=BV.pal;renderBoard()}
// The 13 palette chips are the only way to put a piece on the board or empty a square, so they
// are rendered next to the board at narrow widths (where the panel below it is off screen) and
// inside the panel at wide ones, from this one string.
function palHTML(){return ['K','Q','R','B','N','P'].map(p=>`<button data-pal="w${p}" class="${BV.pal==='w'+p?'on':''}" title="${L('قطعة بيضاء','White piece')}">${pcs('w'+p)}</button>`).join('')
 +`<button data-pal="x" class="pal-empty${BV.pal==='x'?' on':''}" title="${L('مربع فارغ','Empty square')}" aria-label="${L('مربع فارغ','Empty square')}"></button>`
 +['K','Q','R','B','N','P'].map(p=>`<button data-pal="b${p}" class="${BV.pal==='b'+p?'on':''}" title="${L('قطعة سوداء','Black piece')}">${pcs('b'+p)}</button>`).join('')}
function renderBoard(){
 const el=$('#bpanel'),ed=BV.mode==='edit',narrow=innerWidth<=860;
 $('#v-board .gm').classList.toggle('play',!ed);
 const canU=ed?BV.hist.length>0:EB.hist.length>0,canR=ed?BV.fut.length>0:EB.fut.length>0;
 $('#ctl2').innerHTML=`<button class="btn" data-b="undo" title="${L('تراجع','Undo')}" aria-label="${L('تراجع','Undo')}"${canU?'':' disabled'}>${ic('undo-2')}</button><button class="btn" data-b="redo" title="${L('إعادة','Redo')}" aria-label="${L('إعادة','Redo')}"${canR?'':' disabled'}><svg class="i rdx"><use href="#i-undo-2"/></svg></button><button class="btn" data-b="flip" title="${L('اقلب','Flip')}" aria-label="${L('اقلب','Flip')}">${ic('arrow-up-down')}</button>`
 +`<button class="btn far${ed?' pri':''}" data-b="${ed?'go':'edit'}">${ed?`${ic('zap')} ${L('ابدأ اللعب وحلّل بنفسك','Start playing & analyzing')}`:`${ic('eraser')} ${L('تعديل الوضع','Edit position')}`}</button>`;
 el.innerHTML=`<h3>${ic('grid-2x2')} ${L('محرر الرقعة والتحليل الحر','Board editor & free analysis')}</h3><div class="row"><button class="btn" data-b="start">${ic('rotate-ccw')} ${L('الوضع الابتدائي','Starting position')}</button><button class="btn" data-b="empty">${ic('eraser')} ${L('رقعة فارغة','Empty board')}</button></div>`+
 (ed?`<p class="mu" style="margin:12px 0 4px">${L('اسحب قطعة إلى الرقعة، أو انقر عليها ثم على المربع.','Drag a piece onto the board, or click it then click a square.')}</p>
 ${narrow?'':`<div class="pal">${palHTML()}</div>`}
 <div class="row" style="margin-top:10px;justify-content:space-between;gap:10px"><button class="btn sm" data-pal="">${ic('x')} ${L('إلغاء الاختيار','Deselect')}</button><div class="row" style="gap:8px;align-items:center;margin:0"><span class="mu">${L('صاحب الدور','Side to move')}:</span><div class="seg"><button data-turn="w" class="${BV.turn==='w'?'on':''}">${L('الأبيض','White')}</button><button data-turn="b" class="${BV.turn==='b'?'on':''}">${L('الأسود','Black')}</button></div></div></div>
 <div class="row" style="margin-top:12px"><input id="fen" style="flex:1;direction:ltr" value="${esc(gridFen(BV.grid,BV.turn,BV.ep))}" spellcheck="false"><button class="btn" data-b="fen">${ic('check')} ${L('حمّل FEN','Load FEN')}</button></div>
 ${BV.err?`<p class="err" style="margin:8px 0 0">${esc(BV.err)}</p>`:''}
`
 :`<p class="mu" style="margin:12px 0 4px">${L('اضغط على قطعة ثم على المربع الذي تريد نقلها إليه. يقيّم المحرك كل وضع ويعرض لك الخطوط الأفضل. يمكنك التراجع أو العودة لتعديل الوضع.','Click a piece, then a square. The engine evaluates every position and shows the best lines. You can undo or go back to editing.')}</p><div class="row"><input id="fen" style="flex:1;direction:ltr" value="${esc(EB.fen)}" readonly><button class="btn" data-b="cfen">${ic('copy')} FEN</button></div>`);
 const bp=$('#bpal');if(bp){bp.hidden=!(ed&&narrow);bp.innerHTML=(ed&&narrow)?palHTML():''}
  if(ed){drawBoard($('#bd2'),{grid:BV.grid,flip:BV.flip,sel:BV.sel});setEval($('#bw2'),0,BV.flip);$('#ln2').innerHTML=''}else EB.render()}
function bdSq(sq){
 if(BV.mode==='play'){EB.click(sq);return}
 bdSnap();
 if(BV.pal){if(BV.pal==='x')delete BV.grid[sq];else BV.grid[sq]=BV.pal;BV.ep='-';BV.err='';BV.sel=null}
 else if(BV.sel&&BV.sel!==sq){BV.grid[sq]=BV.grid[BV.sel];delete BV.grid[BV.sel];BV.ep='-';BV.sel=null}else BV.sel=BV.grid[sq]?sq:null;
 renderBoard()}
function gridErr(g,turn){const ks={w:0,b:0};let pawn=false;for(const s in g){if(g[s][1]==='K')ks[g[s][0]]++;if(g[s][1]==='P'&&(s[1]==='1'||s[1]==='8'))pawn=true}
 if(ks.w!==1||ks.b!==1||pawn)return L('الوضع غير صالح: يجب ملك واحد لكل لون، ولا بيادق في الصف الأول أو الأخير.','Invalid position: each side needs exactly one king, and no pawns on the first or last rank.');
 try{if(new Chess(gridFen(g,turn==='w'?'b':'w')).in_check())return L('الوضع غير قانوني: الملك الذي ليس دوره تحت كش.','Illegal position: the side not to move is in check.')}catch(e){return L('الوضع غير صالح.','Invalid position.')}
 return''}
function bdGo(){const fen=gridFen(BV.grid,BV.turn,BV.ep),e=gridErr(BV.grid,BV.turn);
 if(e||!new Chess().validate_fen(fen).valid){BV.err=e||L('الوضع غير صالح.','Invalid position.');renderBoard();return}
 BV.err='';BV.mode='play';EB.on=true;EB.note='';EB.start(fen);renderBoard()}
/* ---------- router ---------- */
function route(v){VIEW=v;document.body.classList.toggle('game-open',v==='game');document.body.classList.toggle('bd-open',v==='board');if(v==='home')renderImportHint();$$('main > section').forEach(s=>s.hidden=s.id!=='v-'+v);$$('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.nav===(v==='game'?'home':v)));
 const el=$('#v-'+v);el.style.animation='none';void el.offsetWidth;el.style.animation='';scrollTo(0,0);renderView()}
function renderView(){if(VIEW==='lib')renderLib();else if(VIEW==='stats')renderStats();else if(VIEW==='set'){renderSet();renderSetAbout()}else if(VIEW==='board')renderBoard()}
const curFen=()=>vr?vr.fens[vr.k]:P.fens[cur];
function startExplore(){EX.note=L('جرّب حركاتك — يقيّم المحرك كل وضع.','Try your own moves — the engine evaluates each position.');RT=null;EX.start(curFen());setTab(TAB)}
/* ---------- events ---------- */
document.addEventListener('click',e=>{
 if(e.target.closest('.bd'))return;
 // The library card's overflow menu: one tap opens it, a tap anywhere else closes it, and the
 // delete inside it is the only thing in it. Only one card's menu is open at a time.
 {const ob=e.target.closest('#v-lib [data-ov]'),shut=()=>{$$('#v-lib .ovm').forEach(m=>{m.hidden=true});$$('#v-lib [data-ov]').forEach(b2=>b2.setAttribute('aria-expanded','false'))};
  if(ob){const m=ob.parentNode.querySelector('.ovm'),was=m&&!m.hidden;shut();if(m&&!was){m.hidden=false;ob.setAttribute('aria-expanded','true')}return}
  if(!e.target.closest('#v-lib .ovm'))shut()}
 const tr=e.target.closest('#p-sum .cls .cr[data-cls]');
 if(tr){const sp=e.target.closest('.cw,.cb'),k=tr.dataset.cls,s=sp?(sp.classList.contains('cw')?'w':'b'):null;CF=CF&&CF.k===k&&CF.s===s?null:{k,s};$$('#p-sum .cls .cr[data-cls]').forEach(r=>r.classList.toggle('on',!!CF&&r.dataset.cls===CF.k));flt();return}
 const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.nav){route(d.nav);return}
 if(d.act==='retryeng'){setEngineNote(L('يتم تجربة المحرك مرة أخرى…','Trying the desktop engine again…'),false);POOL=[];KIND='';ensureEngine().then(()=>{fillDepth();setEngineNote('',false);toast(L('المحرك يعمل','Desktop engine is running'))}).catch(e=>setEngineNote(L('لا يزال تعذّر تشغيله (','Still not starting (')+desc(e)+')',true));return}
 if(d.sync){refreshAcct(d.sync,true);toast(L('يتم التحديث…','Refreshing…'));return}

 if(d.tab){setTab(d.tab);return}
 const ep=e.target.closest('[data-empty-pgn]');
 if(ep){route('home');const t2=$('#pgn');if(t2){t2.focus();t2.scrollIntoView({block:'center',behavior:'smooth'})}e.preventDefault();return}
 if(d.s&&b.parentNode.id==='isite'){$$('#isite button').forEach(x=>x.classList.toggle('on',x===b));
  ISITE=d.s;$('#iuser').value=SET.me[ISITE]||'';$('#gl').innerHTML='';$('#iprof').innerHTML='';renderImportHint();return}
 if(d.open){openEntry(d.open);return}
 if(d.del){store.del(d.del).then(()=>{renderLib();renderRecent()});return}
 if(d.ig!==undefined){const g=IG[+d.ig];$('#pgn').value=g.pgn;analyzeText(g.pgn,{av:{w:g.w.a,b:g.b.a},tc:g.tc,url:g.url,site:ISITE});return}
 if(d.i!==undefined&&!b.dataset.act){mv(+d.i);return}
 if(d.var!==undefined){const k=+d.var;vr=k&&LN?{...LN,k}:null;board();return}
 if(d.ms){MS=d.ms;renderMis();return}
 if(d.x){const X=b.closest('#ln2')?EB:EX;if(d.x==='undo')X.undo();else if(d.x==='reset'){X.reset(X.fen0);X.render();X.analyze()}else if(d.x==='back'){EX.on=false;RT=null;EX.note='';board()}else if(d.x==='again')retryAgain();else if(d.x==='next')nextRetry();else if(d.x==='hint')retryHint();else if(d.x==='skip')nextRetry();return}
 if(d.act){const a=d.act;
  if(a==='rejudge'){if(P&&P.pgn)analyzeText(P.pgn,P.meta||{});else toast(L('لا يوجد PGN محفوظ','No saved PGN'));return}
  if(a==='new'){route('home')}else if(a==='train')startRetry(misList());else if(a==='retry1')startRetry([+d.i]);
  else if(a==='explore')startExplore();else if(a==='trainw')startRetry(R.map((r,i)=>i).filter(i=>R[i].loss>=10&&R[i].m.color==='w'));else if(a==='trainb')startRetry(R.map((r,i)=>i).filter(i=>R[i].loss>=10&&R[i].m.color==='b'));
  else if(a==='cpgn')copyTxt(annotated());else if(a==='cfen')copyTxt(curFen());
  else if(a==='tobd'){const f=curFen();BV.grid=fenGrid(f);BV.turn=f.split(' ')[1];BV.ep=f.split(' ')[3]||'-';BV.mode='play';EB.on=true;EB.note='';EB.start(f);route('board')}
  return}
 if(d.a){if(!P||!R)return;const a=d.a;if(a==='s')mv(0);else if(a==='p')mv(cur-1);else if(a==='n')mv(cur+1);else if(a==='e')mv(1e9);else if(a==='f'){flip=!flip;board()}
  return}
 if(d.b){const a=d.b;
  if(a==='undo'){if(BV.mode==='play')EB.undo();else bdUndo(true)}
  else if(a==='redo'){if(BV.mode==='play')EB.redo();else bdUndo(false)}
  else if(a==='flip'){BV.flip=!BV.flip;renderBoard()}else if(a==='snd'){SET.snd=!SET.snd;store.set();renderBoard()}
  else if(a==='start'){bdSnap();BV.grid=fenGrid(START);BV.turn='w';BV.ep='-';BV.mode='edit';BV.err='';BV.sel=null;EB.on=false;renderBoard()}
  else if(a==='empty'){bdSnap();BV.grid={};BV.turn='w';BV.ep='-';BV.mode='edit';BV.err='';BV.sel=null;BV.pal=null;EB.on=false;renderBoard()}
  else if(a==='edit'){BV.grid=fenGrid(EB.fen);BV.turn=EB.fen.split(' ')[1];BV.ep=EB.fen.split(' ')[3]||'-';BV.mode='edit';EB.sel=null;EB.on=false;BV.fut=[];renderBoard()}
  else if(a==='go')bdGo();else if(a==='cfen')copyTxt(EB.fen);
  else if(a==='fen'){const f=($('#fen').value||'').trim(),v=new Chess().validate_fen(f);if(v.valid){bdSnap();BV.grid=fenGrid(f);BV.turn=f.split(' ')[1]||'w';BV.ep=f.split(' ')[3]||'-';BV.err=gridErr(BV.grid,BV.turn)}else BV.err=L('ملف FEN غير صالح.','Invalid FEN.');renderBoard()}
  return}
 if(d.pal!==undefined){if(PALDRAG)return;BV.pal=d.pal||null;BV.sel=null;renderBoard();return}
 if(d.turn){BV.turn=d.turn;renderBoard();return}
 if(d.set){const[k,v]=d.set.split(':');
  if(k==='lang'){SET.lang=v;applyLang()}else if(k==='theme'){SET.theme=v;setTheme(v);if(P&&R)graph()}else if(k==='board'){SET.board=v;if(P&&R&&VIEW==='game')board();else renderView()}
  else if(k==='snd'){SET.snd=v==='1'}else if(k==='acc'){SET.me.c=($('#sme-c').value||'').trim().toLowerCase();SET.me.l=($('#sme-l').value||'').trim().toLowerCase();toast(L('تم الحفظ','Saved'))}
  else if(k==='restore'){$('#rfile').click();return}
  else if(k==='export'){exportBackup();return}
  else if(k==='wipe'){if(b.dataset.sure){store.wipe().then(()=>{renderSet();renderRecent();toast(L('تم المسح','Deleted'))})}else{b.dataset.sure=1;b.lastChild.textContent=' '+L('متأكد؟ اضغط مرة أخرى','Sure? Click again');return}}
  store.set();if(k!=='lang')renderSet();return}
 if(b.id==='igo'){doImport();return}
 if(b.id==='go'){const t=$('#pgn').value,g=splitPgn(t);if(g.length>1)showPgnGames(g);else analyzeText(t);return}
 if(b.id==='imore'){doImport(true);return}
 if(b.dataset&&b.dataset.impmore){IMPWIN+=40;renderGames();return}
 if(b.id==='pup'){$('#pfile').click();return}
 if(b.dataset&&b.dataset.lang){SET.lang=b.dataset.lang;store.set();applyLang()}
});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='pgn')t.dir=t.value?'ltr':document.documentElement.dir;
 if(t.id==='vol'){SET.vol=+t.value;t.style.setProperty('--v',(SET.vol*100)+'%');const pv=$('#volpct');if(pv)pv.textContent=Math.round(SET.vol*100)+'%';clearTimeout(VOLT);VOLT=setTimeout(()=>{store.set();sfx('move')},250)}
 else if(t.id==='lsrch'){clearTimeout(SRCHT);SRCHT=setTimeout(renderLib,120)}});
$('#dp').addEventListener('change',e=>{SET.di=e.target.selectedIndex;store.set();syncDD()});
$('#anclr').addEventListener('click',()=>{clearAN();board()});
let TIP=null,TIPT=null,SRCHT=null;
function tipEl(){if(!TIP){TIP=document.createElement('div');TIP.className='tip';document.body.appendChild(TIP)}return TIP}
document.addEventListener('pointerover',e=>{const t=e.target.closest&&e.target.closest('[title]');clearTimeout(TIPT);if(!t)return;const txt=t.getAttribute('title');if(!txt)return;
 t.setAttribute('data-tip',txt);t.removeAttribute('title');
 TIPT=setTimeout(()=>{const el=tipEl();el.textContent=txt;el.dataset.show='1';const r=t.getBoundingClientRect();const w=el.offsetWidth;
  let x=Math.round(r.left+r.width/2-w/2);x=Math.max(8,Math.min(x,innerWidth-w-8));el.style.left=x+'px';el.style.top=Math.round(r.bottom+7)+'px'},420)});
document.addEventListener('pointerout',e=>{const t=e.target.closest&&e.target.closest('[data-tip]');if(!t)return;clearTimeout(TIPT);if(TIP)TIP.dataset.show='0';t.setAttribute('title',t.getAttribute('data-tip'));t.removeAttribute('data-tip')});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;
 $$('#v-lib .ovm:not([hidden])').forEach(m=>{m.hidden=true;const b2=m.parentNode.querySelector('[data-ov]');if(b2)b2.setAttribute('aria-expanded','false')})});
(function(){const d=$('#ddp'),b=$('#ddb'),m=$('#ddm');if(!d||!b||!m)return;
b.addEventListener('click',e=>{e.stopPropagation();const open=d.getAttribute('data-ddopen')==='1';if(open){closeDD();return}d.setAttribute('data-ddopen','1');m.hidden=false;b.setAttribute('aria-expanded','true');const ch=b.querySelector('.ddc');if(ch)ch.style.transform='rotate(90deg)';const c=m.querySelector('[aria-selected="true"]');if(c)c.focus()});
m.addEventListener('click',e=>{const t=e.target.closest('[data-di]');if(!t)return;const s=$('#dp');s.selectedIndex=+t.dataset.di;s.dispatchEvent(new Event('change'));closeDD();b.focus()});
m.addEventListener('keydown',e=>{const items=[...m.querySelectorAll('[data-di]')];const i=items.indexOf(document.activeElement);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i-1);items[n].focus()}else if(e.key==='Enter'||e.key===' '){e.preventDefault();if(document.activeElement.dataset&&document.activeElement.dataset.di!=null)document.activeElement.click()}});
document.addEventListener('click',e=>{if(!d.contains(e.target))closeDD()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDD()});
})();
function impLock(b){const u=$('#pup');if(u)u.disabled=b;document.querySelectorAll('[data-ig]').forEach(x=>x.disabled=b)}
$('#pfile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';
 if(!f)return;
 if(busy){toast(L('هناك تحليل قيد التشغيل — انتظر أو ألغِه أولًا.','An analysis is already running — wait for it or cancel it first.'));return}
 if(f.size>8e6){toast(L('الملف أكبر من 8 ميجابايت. قسّمه أو الصق النص بدلًا من الملف.','That file is over 8 MB. Split it up, or paste the text instead.'));return}
 const r=new FileReader();
 r.onload=()=>{const t=String(r.result).slice(0,8e6),g=splitPgn(t);$('#pgn').value=g.length>1?'':t;if(g.length>1)showPgnGames(g)};
 r.onerror=()=>toast(L('تعذّرت قراءة هذا الملف.','Could not read that file.'));
 r.readAsText(f)});
$('#iuser').addEventListener('keydown',e=>{if(e.key==='Enter')doImport()});
$('#gr').addEventListener('click',e=>{if(!EV)return;const r=e.currentTarget.getBoundingClientRect();mv(Math.round((e.clientX-r.left)/r.width*(EV.length-1)))});
const typing=e=>{const t=e.target;return !!t&&(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)||t.isContentEditable)};
const flipBtn=()=>document.querySelector('[data-a=f]');
document.addEventListener('keydown',e=>{
 const mod=e.ctrlKey||e.metaKey,k=e.key;
 if(k==='Escape'){if(busy&&ABORT){e.preventDefault();cancelAnalysis();return}if(EX.on&&!RT){EX.on=false;EX.note='';board()}return}
 if(mod&&(k==='o'||k==='O')){e.preventDefault();$('#pup').click();return}
 if(mod&&(k==='f'||k==='F')){e.preventDefault();if(VIEW!=='lib')route('lib');const s=$('#lsrch');if(s){s.focus();s.select()}return}
 if(typing(e)||mod)return;
 if(VIEW==='game'&&R){
  if(k==='ArrowLeft'){e.preventDefault();mv(cur-1)}
  else if(k==='ArrowRight'){e.preventDefault();mv(cur+1)}
  else if(k==='Home'){e.preventDefault();mv(0)}
  else if(k==='End'){e.preventDefault();mv(1e9)}
  else if(k==='f'||k==='F'){const b=flipBtn();if(b)b.click()}
 }});
document.addEventListener('paste',e=>{
 if(typing(e))return;
 const cd=e.clipboardData||window.clipboardData;const t=cd?cd.getData('text'):'';
 if(!t||t.length<12||!/\[|\b\d+\./.test(t))return;
 const box=$('#pgn');if(!box)return;e.preventDefault();route('home');box.value=t;box.dispatchEvent(new Event('input'));
 toast(L('تم اللصق. اضغط حلّل اللعبة.','Pasted. Press Analyze game.'))});
/* ---------- drag & drop wiring ---------- */
const gridAt=()=>fenGrid(EX.on?EX.fen:curFen());
attachDrag($('#bd1'),{flip:()=>flip,pieceAt:sq=>R?(gridAt()[sq]||null):null,
 pick:sq=>{if(!R)return;if(!EX.on)startExplore();EX.select(sq)},
 ann:()=>board(),
 click:sq=>{if(!R)return;if(!EX.on&&!EX.sel&&!(gridAt()[sq])){toggleANSq(sq);board();return}if(!EX.on)startExplore();EX.click(sq)},
 drop:(f,t)=>{if(!R)return false;if(!EX.on)startExplore();if(t&&t!==f)return EX.tryMove(f,t);EX.sel=null;EX.render();return false}});
attachDrag($('#bd2'),{flip:()=>BV.flip,pieceAt:sq=>BV.mode==='play'?(fenGrid(EB.fen)[sq]||null):(BV.grid[sq]||null),
 pick:sq=>{if(BV.mode==='play')EB.select(sq);else{BV.sel=sq;drawBoard($('#bd2'),{grid:BV.grid,flip:BV.flip,sel:BV.sel})}},
 click:sq=>bdSq(sq),
 drop:(f,t)=>{if(BV.mode==='play'){if(t&&t!==f)return EB.tryMove(f,t);EB.sel=null;EB.render();return false}
  bdSnap();if(!t)delete BV.grid[f];else if(t!==f){BV.grid[t]=BV.grid[f];delete BV.grid[f]}BV.sel=null;BV.ep='-';BV.err='';renderBoard();return true}});
document.addEventListener('pointerdown',e=>{const b=e.target.closest('.pal button[data-pal]');if(!b||!b.dataset.pal)return;if(e.pointerType==='mouse'&&e.button!==0)return;
 const pid=b.dataset.pal,bd=$('#bd2'),size=bd.getBoundingClientRect().width/8,x0=e.clientX,y0=e.clientY,id=e.pointerId;let g=null,moved=false;
 const mvf=ev=>{if(ev.pointerId!==id)return;if(!moved){if(Math.hypot(ev.clientX-x0,ev.clientY-y0)<5)return;moved=true;g=ghost(pid,size)}g.style.left=ev.clientX+'px';g.style.top=ev.clientY+'px';hover(bd,sqFromPt(bd,ev.clientX,ev.clientY,BV.flip))};
 const up=ev=>{if(ev.pointerId!==id)return;window.removeEventListener('pointermove',mvf);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);if(g)g.remove();hover(bd,null);
  if(moved){PALDRAG=true;const t=ev.type==='pointercancel'?null:sqFromPt(bd,ev.clientX,ev.clientY,BV.flip);if(t&&BV.mode==='edit'){bdSnap();if(pid==='x')delete BV.grid[t];else BV.grid[t]=pid;BV.ep='-';BV.err='';renderBoard()}setTimeout(()=>{PALDRAG=false},50)}};
 window.addEventListener('pointermove',mvf);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up)});
/* ---------- init ---------- */
function drawSign(){const KN=['..XX......','..XXXX....','.XXXXXX...','.XXOXXXX..','XXXXXX.XX.','XXXXX..XX.','..XXXX.XX.','..XXXXXX..','.XXXXXXXX.','XXXXXXXXXX'];
 $('#pk').innerHTML=KN.map((r,y)=>[...r].map((c,x)=>c==='.'?'':`<rect x="${x}" y="${y}" width="1" height="1" fill="${c==='O'?'#14161a':'#7fb13c'}"/>`).join('')).join('')}
/* ---------- window chrome (desktop build only) ---------- */
(function(){const cl=window.cl;if(!cl)return;
 document.documentElement.classList.add('desktop');document.documentElement.classList.add(cl.platform==='darwin'?'mac':'win');
 const paint=v=>{document.documentElement.classList.toggle('max',!!v);
  const b=$('#wmax');if(b){b.innerHTML=`<svg class="i"><use href="#i-win-${v?'restore':'max'}"/></svg>`;b.title=v?L('استرجاع','Restore'):L('تكبير','Maximize')}};
 $('#wmin').addEventListener('click',()=>cl.min());
 $('#wmax').addEventListener('click',()=>cl.max());
 $('#wclose').addEventListener('click',()=>cl.close());
 cl.onState(paint);
 // Windows and macOS turn a double-click on a drag region into maximize themselves; Linux does not.
 if(cl.platform==='linux')$('#hd').addEventListener('dblclick',e=>{if(e.target.closest('button,input,select,a,#me'))return;cl.max()});
})();
(async()=>{drawSign();await store.load();document.documentElement.dataset.theme=SET.theme||'auto';ISITE='c';
 $('#iuser').value=SET.me.c||'';applyLang();renderMe();route('home');loadSounds();ensureEngine().then(()=>{fillDepth();if(MODE==='app'&&VIEW==='set')renderSet()}).catch(()=>{})})();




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
