import { CLS, winPct, wpf, lossPct, judgeRow, gameAccuracy, hasLine } from './js/domain/judge.js';
import { pickBestWorst, explainMove } from './js/domain/explain.js';
import * as CLStats from './js/domain/stats.js';
import * as CLOpenings from './js/domain/openings.js';
import { CLUI } from './clui.js';
import {
  SET, DB, AN, ERRS, P, cur, VIEW, TAB, EV, R, RT, LN, vr, flip, MS, CF, DEPTH, ISITE, IG,
  setGame, setCur, setView, setTabValue, setEV, setRows, setRetry, setLine, setViewRow,
  setFlip, setMineSide, setConfirm, setDepth, setSite, setImportGames, levelFor,
} from './js/state/store.js';
import { D, L, setLang } from './js/i18n/index.js';

const VERSION=(/** @type {HTMLElement} */ (document.querySelector('meta[name=cl-version]'))||{}).content||'';
let ANR=null;   // board annotations: arrows and square highlights
import { $, $$, esc } from './js/ui/dom.js';
import { ic, pcs } from './js/ui/icons.js';
import { fenGrid, epOk, gridFen } from './js/domain/fen.js';
import { parse, mat, losesMaterial } from './js/domain/pgn.js';
import { api } from './js/services/api.js';
import { toast } from './js/ui/toast.js';
import { desc } from './js/util/errors.js';
import { store } from './js/services/library-store.js';
import { goodGames, restoreGames } from './js/services/backup.js';
import { paintEngineNote, setEngineNote } from './js/ui/engine-note.js';
import { hue, avatar } from './js/ui/avatar.js';
import { sfText, mkURL, spawn } from './js/services/engine-files.js';
import './js/ui/chrome.js';   // the desktop title bar and the panel fade wire themselves up
import { play, snd, sndEnd, sfx, loadSounds, useSettings } from './js/services/sound.js';

/* ---------- state ---------- */
setLang(SET.lang);   // the first paint already has to be in the right language
useSettings(SET);    // the sound module reads the volume and the on/off switch from here
let ANST=null,POOL=[],KIND='',busy=false,OLDAN=false,VOLT=0;
// Analysis results are cached by position so re-opening a game is instant, but the cache is
// keyed by fen+depth+movetime and nothing ever removed an entry: a long session walked the
// memory up for as long as it ran. Oldest-first eviction keeps the recent games hot.
const CACHE=new Map(),CACHE_MAX=8000;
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
// Arabic counts a noun four ways and agrees the adjective with it: one, two, three to ten, then
// eleven and up. One template with the number dropped in reads as broken Arabic at three of the
// four, so every counted string names all four forms.
const CNTn=(n,one,two,few,many)=>n===1?one:n===2?two:(n>=3&&n<=10)?few.replace('#',n):many.replace('#',n);
const GAMES=n=>L(CNTn(n,'لعبة واحدة','لعبتين','# ألعاب','# لعبة'),n+' game'+(n===1?'':'s'));
// "Show 60 more of 200". The counted noun agrees with the number, so it goes through CNTn like
// every other counted string instead of standing a bare numeral in front of it.
const moreOf=(n,total)=>L('اعرض '+CNTn(n,'لعبة أخرى','لعبتين أخريين','# ألعاب أخرى','# لعبة أخرى')+' من '+total,'Show '+n+' more of '+total);
const applyLang=()=>{setLang(SET.lang);const ar=SET.lang==='ar';document.documentElement.lang=SET.lang;document.documentElement.dir=ar?'rtl':'ltr';
 $$('[data-l]').forEach(e=>e.textContent=D[e.dataset.l][ar?0:1]);$$('[data-lp]').forEach(e=>e.placeholder=D[e.dataset.lp][ar?0:1]);$$('[data-lt]').forEach(e=>e.title=D[e.dataset.lt][ar?0:1]);
// Attributes carry words too: an Arabic screen with an English aria-label reads as English to
// anyone on a screen reader. They are set here, with the rest of the language.
const A=[['#appnav',ar?'التنقل':'Main'],['#iuser',ar?'اسم المستخدم':'username'],['.tbgear',ar?'الإعدادات':'Settings'],['#anclr',ar?'امسح الأسهم':'Clear arrows']];
A.forEach(([q,t])=>{const e=$(q);if(e)e.setAttribute('aria-label',t)});
$('#pgn').dir=$('#pgn').value?'ltr':document.documentElement.dir;syncNavGame();fillDepth();paintEngineNote();renderRecent();if(IG.length)renderGames();else renderImportHint();if(P&&R)renderGameAll();render()};
/* ---------- icons / pieces ---------- */
// SAN is LTR content: inside an RTL sentence the trailing '+' jumps to the front unless the
// move is isolated, so every move printed inside a sentence goes through here.
function fig(san,col,num){let s,m=/^([KQRBN])(.*)$/.exec(san);
 if(m)s=pcs(col+m[1])+esc(m[2]);else if(/^O-O/.test(san))s=pcs(col+'K')+esc(san);else s=pcs(col+'P')+esc(san);
 return `<span class="san">${num?esc(num)+' ':''}${s.replace(/=([QRBN])/g,(_,p)=>'='+pcs(col+p))}</span>`}
const pnum=i=>Math.ceil((i+1)/2)+(P.moves[i].color==='w'?'.':'…');
// The nine verdicts, in both languages. Feminine because the noun the reader supplies is
// نقلة; the wording follows what Arabic chess review products already use.
const CL={brilliant:{n:['رائعة','Brilliant'],c:'#1baca6',t:'!!'},great:{n:['عظيمة','Great'],c:'#5c8bb0',t:'!'},book:{n:['كتابية','Book'],c:'#a88865',i:'book'},best:{n:['الأفضل','Best'],c:'#81b64c',i:'star'},excellent:{n:['ممتازة','Excellent'],c:'#81b64c',i:'thumbs-up'},good:{n:['جيدة','Good'],c:'#95b776',i:'check'},inacc:{n:['عدم دقة','Inaccuracy'],c:'#e2b714',t:'?!'},mistake:{n:['خطأ','Mistake'],c:'#e58f2a',t:'?'},miss:{n:['تفويت','Miss'],c:'#ca3431',t:'X'},blunder:{n:['خطأ فادح','Blunder'],c:'#ca3431',t:'??'},
 // Not a tenth verdict: the mark a move carries when the analysis could not judge it at all.
 // It is not in ORDER, so the tally never counts it, and it draws in the muted ink.
 none:{n:['بلا تقييم','Not rated'],c:'#8b8f96',t:'–'}};
const cln=k=>CL[k].n[SET.lang==='ar'?0:1];
// A row's chevron points the way the page reads. The markup carried a literal '\u2039' in both
// languages, so English showed a back-arrow on every row and Arabic showed a forward one.
// The chevron is drawn by the stylesheet from the document's own direction, not baked in here:
// a row rendered while the page was in one language kept that language's arrow after the page
// switched, so the home rows pointed right on an Arabic page while Settings pointed left.
const chev=()=>'';
const ORDER=['brilliant','great','book','best','excellent','good','inacc','mistake','miss','blunder'];
// The mark is a coloured disc with the verdict's own glyph. White ink on the lighter verdict
// colours (teal, blue, yellow) measured 2.4 to 3.3:1 - the mark read as a bullet, not a verdict -
// so the ink is chosen per colour: dark on every verdict light enough to carry it, white only on
// the blunder red, which is too dark for it.
const lumOf=h=>{const v=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.03928?c/12.92:Math.pow((c+.055)/1.055,2.4));return .2126*v[0]+.7152*v[1]+.0722*v[2]};
const inkOf=k=>lumOf(CL[k].c)>0.2?'#04200E':'#FFFFFF';
const clg=k=>CL[k].i?ic(CL[k].i):CL[k].t,bdg=k=>`<span class="bdg" style="background:${CL[k].c};color:${inkOf(k)}">${clg(k)}</span>`;
const evTxt=c=>Math.abs(c)>=9000?(c>0?'+':'−')+'M'+(1e4-Math.abs(c)):(c>=0?'+':'−')+(Math.abs(c)/100).toFixed(1);
/* ---------- storage ---------- */
window.addEventListener('unhandledrejection',e=>{const r=e.reason;if(r&&r.code==='aborted')e.preventDefault()});
;
/* ---------- engine ---------- */
// NOT SPLIT, and this is the note that says why. Moving this section to js/services/engine-client.js
// was tried twice on 18 December and reverted both times. The first attempt threw at runtime: a
// line inside the moved code assigned to JUDGE_D, which becomes an imported binding once the state
// lives in the store. The second attempt routed that through the store's setter and still changed
// the render: the settings screen moved by roughly half a frame and the game screen by a third of
// one, with no page error. Something in this section is read at a different moment once it lives
// in its own module, and the pixel comparison cannot say which line. The section also has to move
// together with the board, the explorer and the game view, because those four call each other.
// That is a restructure rather than an extraction, and it needs its own pass with a bisect.
async function initInline(){
 // The Light switch is a promise about this machine's footprint, so the in-page engine keeps it
 // too: one process instead of the pool. Without this the switch did nothing whenever the desktop
 // engine was unavailable, and the line above it went on naming a pool the switch had not changed.
 const n=SET.light?1:Math.min(4,Math.max(1,(navigator.hardwareConcurrency||2)-1));
 for(const kind of ['wasm','asm']){
  try{const url=await mkURL(kind),k=kind==='asm'?Math.min(n,2):n;POOL=await Promise.all(Array.from({length:k},()=>spawn(url)));KIND=kind;ENGT=kind==='wasm'?`Stockfish 19 Lite · ${k} thread${k===1?'':'s'}`:'Stockfish 10';return}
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
// The level a machine gets when the user has not chosen one; the rule is levelFor in the store, so
// a test can read it without a window. It only decides the starting point, and it runs when the
// engine is known - which is why a level picked through the control marks itself as chosen.
function autoLevel(){SET.di=levelFor(KIND==='native',CORES,SET.diChosen,SET.di)}
// What the engine is, shown next to the depth control: name, threads, hash. When the native
// engine cannot start the app says so out loud instead of quietly switching to the slower
// in-page engine and letting the analysis feel broken.
// The engine note is a state, not a string: it is re-drawn when the language changes, so an
// Arabic sentence never survives into the English UI (and the raw server error never ships).
async function initPool(){
 try{const j=await api('/api/info');if(!j.name)throw new Error((j&&j.message)||'the engine is not running');
  POOL=Array.from({length:Math.max(1,Math.min(8,j.pool||1))},()=>({native:true}));KIND='native';SECURE=!!j.secure;
  const th=n=>n+(n===1?' thread':' threads');
  CORES=Math.max(1,j.cores||j.threads||1);
  ENGT=(j.pool>1?`${j.name} · ${j.pool}×${th(j.threads)} · ${j.hash}MB`:`${j.name} · ${th(j.threads)} · ${j.hash}MB`);
  autoLevel();setEngineNote(ENGT,false);return}catch(e){ERRS.push('native: '+desc(e));
   setEngineNote('',true)}
 await initInline();autoLevel()}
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
  if(moves&&moves[i]&&hasLine(L)){const u=moves[i].uci,top=(L[0].pv||[])[0],alt=(L[1]&&L[1].pv||[])[0];
   if(u===top)L.played=L[0].cp;else if(u===alt)L.played=L[1].cp;
   // The played move's own search can come back with no line at all, and the protocol's
   // {cp:0,pv:[]} placeholder is not a score. Recording it judged the move against a fabricated
   // dead-equal position; unknown is the honest answer, and evaluate() then refuses to judge it.
   else{const p=await an(w,fens[i],d,mt,u);L.played=hasLine(p)?p[0].cp:null}}
  out[i]=L;if(tk&&tk.stop)throw CANC();onp(++done)}};
 await Promise.all(POOL.map(step));return out}
// Hard per-position time cap in ms, by level. The time is what buys depth: on the shipped engine
// 15s reaches 29 on a middlegame position, so Max is a ceiling the search gets close to and does
// not always touch. Four levels, four values, and the four labels line up with them one to one.
// The desktop engine tops out at 30; the in-page one keeps its own short ladder, because a wasm
// search that asks for 30 finishes long after the reader has given up.
const BUDGET={18:600,22:3000,26:8000,30:15000};
const depths=()=>KIND!=='wasm'&&KIND!=='asm'?[18,22,26,30]:[12,14,16,18];
function fillDepth(){const s=$('#dp'),d=depths(),cap=KIND!=='wasm'&&KIND!=='asm';
 // Four names for four values, in both engines: the list and the names have to be the same
 // length, or the last levels print as "undefined" next to a real number.
 const n=[L('سريع','Fast'),L('متوازن','Balanced'),L('قوي','Strong'),L('أقصى','Max')];s.innerHTML=d.map((v,i)=>`<option value="${v}"${i===SET.di?' selected':''}>${n[i]} (${cap?(BUDGET[v]/1000).toFixed(1)+'s · '+v:v})</option>`).join('');syncDD()}
function syncDD(){const s=$('#dp'),lab=$('#ddlab'),m=$('#ddm');if(!s||!lab||!m)return;const o=[...s.options];const cur=s.selectedIndex<0?0:s.selectedIndex;lab.textContent=o[cur]?o[cur].textContent:'';m.innerHTML=o.map((op,i)=>`<button type="button" role="option" data-di="${i}" aria-selected="${i===cur}"><span>${op.textContent}</span><svg class="i tick"><use href="#i-check"/></svg></button>`).join('')}
/* ---------- the opening book and the judge ---------- */
let OP,OPRE,BOOK=null;
function opInit(){if(OP)return;OP=BOOK||{};OPRE=CLOpenings.prefixSet(OP)}
// The book arrives after the first paint, so the state it feeds is set here rather than read off
// the window: the app owns its own opening state, the bootstrap only fetches the file.
export function setOpeningBook(book){
 OP=book;opInit();
 if(!P||!P.moves||!P.moves.length||(P.hd&&P.hd.FEN))return;
 const sn=P.moves.map(m=>m.san.replace(/[+#]/g,''));
 const opn=CLOpenings.analyse(sn,OP,OPRE);
 if(opn.name&&opn.name!==P.open){P.open=opn.name;gameHeader()}
}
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
  // The next position's evaluation is only evidence when the engine actually answered for it.
  // The protocol's "no line" placeholder is a 0.00, and reading it here made a won position look
  // like it had been given away for nothing: the played score became a real-looking 0 and the
  // miss rule fired on a number that does not exist.
  const nx=hasLine(EV[i+1])?EV[i+1][0]:null;if(nx&&typeof nx.cp==='number')return nx.cp;
  const g=new Chess(P.fens[i+1]||P.fens[i]);if(g.in_checkmate())return g.turn()==='w'?-1e4:1e4;
  return null};
 const wAfter=i=>{const c=afterCp(i);return c==null?wBefore(i):winPct(c*sg(i))}
 const sacrificeAt=(i,m)=>{
  if(m.uci!==pv(i,0))return false;
  const reply=pv(i+1,0);
  if(!reply||reply.slice(2,4)!==m.to)return false;  // nothing attacks the square it moved to
  const g=new Chess(P.fens[i+1]),r=g.move({from:reply.slice(0,2),to:reply.slice(2,4),promotion:reply[4]});
  if(!r||!r.captured)return false;
  return losesMaterial(P.fens[i],P.fens[i+1],m.color);
 };
 setRows(P.moves.map((m,i)=>{
  // A position the engine never answered for, or a move whose own score the analysis never found,
  // is not a move we know anything about: the placeholder the protocol returns for "no line" reads
  // as a real 0.00, which put a won position at 50% and turned the next real number into a loss of
  // thirty points on a move that lost nothing. judgeRow refuses those, so neither the tally nor the
  // accuracy is ever built on a number that does not exist.
  const known=!!EV&&hasLine(EV[i]),ac=known?afterCp(i):null;
  const prev=i?P.moves[i-1]:null;
  const cpBest=known?line(i)[0].cp*sg(i):0,cpPlayed=ac==null?null:ac*sg(i);
  const j=judgeRow({known,ac,m,best:known?pv(i,0):null,
   alts:known?line(i).map(x=>({uci:x.pv&&x.pv[0],w:winPct(x.cp*sg(i))})):[],
   legalCount:new Chess(P.fens[i]).moves().length,
   isRecapture:!!(prev&&prev.cap&&m.cap&&prev.to===m.to),sacrifice:known&&sacrificeAt(i,m),
   wBefore:known?wBefore(i):50,wAfter:known&&ac!=null?wAfter(i):50,cpBest,cpPlayed});
  // A known opening line is not an excuse for a bad move: book only masks moves that
  // are also sound. Anything the engine scores as a real loss is judged on its merits.
  // A book move that hands over mate is not book, whatever the book says: this is the same
  // test lossPct makes, applied before the mask instead of after it.
  const bkm=j.k!=='none'&&i<bk&&j.k!=='brilliant'&&j.k!=='great'&&j.loss<CLS.GOOD&&!(cpPlayed!=null&&cpPlayed<=-9000&&!(cpBest<=-9000));
  return{k:bkm?'book':j.k,loss:bkm?0:j.loss,acc:bkm?100:j.acc,forced:j.forced,exempt:j.exempt,best:j.best,m}
 }));
 // White's win% at every position, which is what the accuracy calculation reads.
 P.winW=P.fens.map((f,i)=>winPct(line(i)[0].cp));
 P.acc=gameAccuracy(P.winW,R);
}
function sanOf(i,u){const m=new Chess(P.fens[i]).move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});return m?m.san:u}
function pvSan(fen,pv,n=6){const g=new Chess(fen),o=[];for(const u of pv.slice(0,n)){const tn=g.turn(),num=g.fen().split(' ')[5],m=g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});if(!m)break;o.push({san:m.san,color:tn,num:tn==='w'?num+'.':(o.length?'':num+'…')})}return o}
/* The sentence beside a move, and the two moves the summary cards pick, are in
   js/domain/explain.js: pure functions the test suite can reach. This page owns the state they
   read and nothing else. */
function why(i){const r=R[i];return r&&r.k==='none'?['']:explainMove({row:r,i,ev:EV,fens:P.fens})}
function outcome(){
 const h=P.hd,g=new Chess(P.fens[P.fens.length-1]),t=(h.Termination||'').toLowerCase(),r=h.Result;
 const w=r==='1-0'?'w':r==='0-1'?'b':r==='1/2-1/2'?'d':g.in_checkmate()?(g.turn()==='w'?'b':'w'):null;
 let k=g.in_checkmate()?'mate':/استسلام|resign/.test(t)?'resign':/انسحاب|abandon/.test(t)?'abandon':/وقت|time/.test(t)?'time':null;
 if(w==='d'||!k){if(w==='d')k=g.in_stalemate()||/stalemate|جمود/.test(t)?'stale':/repetition|تكرار/.test(t)||g.in_threefold_repetition()?'rep':/insufficient|نقص|كفاية/.test(t)||g.insufficient_material()?'insuf':/50|خمسين/.test(t)?'fifty':'agree';else k='end'}
 return{w,k}}
const REASON={mate:['بالكش مات','by checkmate'],resign:['بالاستسلام','by resignation'],time:['على الوقت','on time'],abandon:['بالانسحاب','by abandonment'],stale:['بالجمود','by stalemate'],rep:['بالتكرار','by repetition'],insuf:['بنقص القوة','by insufficient material'],fifty:['بقاعدة 50 نقلة','by the 50-move rule'],agree:['بالاتفاق','by agreement'],end:['','']};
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
 // The flip marker used to be the class name 'fl', which is also the app's file-list class: a
 // flipped board's strip inherited display:flex, a 6px gap and a 190px max-height from it, so the
 // eight numbers divided 190px instead of the board and drifted a full square out of line by the
 // bottom ranks. The marker has its own name now.
 const r=document.createElement('div');r.className='crd crd-r'+(fl?' crdflip':'');
 for(let i=0;i<8;i++)r.innerHTML+=`<span>${fl?i+1:8-i}</span>`;
 const f=document.createElement('div');f.className='crd crd-f'+(fl?' crdflip':'');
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
  const b=/** @type {HTMLElement} */ (e.target).closest('button[data-promo]');
  e.preventDefault();e.stopPropagation();
  if(!b)return;
  dropKey();
  ex.choosePromotion(b.dataset.promo)});
}
function setEval(w,cp,fl){const eb=w.querySelector('.eb'),b=w.querySelector('.ebw'),t=w.querySelector('.ebt'),h=wpf(cp);
 b.style.height=h+'%';b.style.setProperty('--h',h+'%');eb.classList.toggle('fl',fl);t.textContent=evTxt(cp);
 const gv=document.getElementById('ghev');if(gv&&w&&w.id==='bw1')gv.textContent=evTxt(cp);
 // The number is a caption for the whole bar, set in the header's whitespace above it. It used to
 // ride at the fill's boundary inside a 12px column, where it could not be drawn at all (the label
 // measured 0px wide), so the bar carried no figure and read as a scrollbar.
 if(t){t.style.top='';t.style.bottom=''}}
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
  const end=boardStatus(this.fen).end||null;sndEnd(end,this.fen);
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
  el.innerHTML=`${RT?`<div class="exn">${L('تمرين','Exercise')} ${RT.k+1} <span class="of">/ ${RT.L.length}</span></div>`:''}<div class="lb">${this.note||''}</div>${c.noAct?'':`<div class="row act">${c.btns?c.btns(this):''}${this.lock?'':`<button class="btn sm ico" data-x="undo" title="${L('تراجع','Undo')}" aria-label="${L('تراجع','Undo')}">${ic('undo-2')}</button><button class="btn sm ico" data-x="reset" title="${L('من البداية','Reset')}" aria-label="${L('من البداية','Reset')}">${ic('rotate-ccw')}</button>`}</div>`}${mvs?`<div class="ch">${mvs}</div>`:''}<div class="ln"${ls?'':' hidden'}>${st.end?ls:this.status==='load'?`<div><span class="dlgsp"></span> ${L('جارٍ التحليل…','Analyzing…')}</div>`:this.status==='err'?`<div class="err">${L('المحرك غير متاح','Engine unavailable')}</div>`:ls}</div>`}
}
const EX=new Explorer({bd:'#bd1',wrap:'#bw1',lines:'#ln',flip:()=>flip,onMove:(m,x)=>RT?retryCheck(m):x.analyze(),btns:x=>`<button class="btn sm" data-x="back">${ic('house')} ${L('العودة إلى اللعبة','Back to game')}</button>${RT?((RT.verdict==='no'?`<button class="btn sm pri" data-x="again">${ic('rotate-ccw')} ${L('حاول مرة أخرى','Try again')}</button>`:RT.verdict==='yes'?`<button class="btn sm pri" data-x="next">${RT.k+1>=RT.L.length?L('تم','Done'):L('التالي','Next')}</button>`:'')+(RT.verdict?`<button class="btn sm" data-x="skip">${ic('chevron-right')} ${L('تخطّي','Skip')}</button>`:`<button class="btn sm" data-x="hint">${ic('lightbulb')} ${L('الحل','Solution')}</button><button class="btn sm" data-x="skip">${ic('chevron-right')} ${L('تخطّي','Skip')}</button>`)):''}`});
Object.defineProperty(EX,'on',{get(){return this._on===true},set(v){this._on=!!v;document.body.classList.toggle('x-on',!!v)}});
/* ---------- game view ---------- */
const accOf=c=>{const a=P.acc&&P.acc[c];return a?Math.round(a*10)/10:0};
const nm=c=>c==='w'?(P.hd.White||L('الأبيض','White')):(P.hd.Black||L('الأسود','Black')),rtg=c=>c==='w'?P.hd.WhiteElo:P.hd.BlackElo;
// A player's name and the rating that belongs to it are one unit, the way a SAN is one unit. In an
// Arabic sentence they are two separate runs, and the bidi algorithm puts the isolated number in
// front of the name: "1771 thibault 1802". A bdi isolates the pair and takes its direction from the
// name, so a Latin name and an Arabic one both read name first, then rating.
const nameRating=(name,rating,cls)=>`<bdi>${esc(name)}${rating?` <span class="${cls||'mu n'}">${esc(rating)}</span>`:''}</bdi>`;
function gameHeader(){
 // The design's header: who played whom, the game's own facts, the result inline-end.
 const ms=mySide(),h=P.hd||{};
 const who=c=>nameRating(nm(c),rtg(c));
 const side=c=>ms===c?` <span class="sm">${L(c==='w'?'بالأبيض':'بالأسود',c==='w'?'as White':'as Black')}</span>`:'';
 const tc=h.TimeControl?`<span class="n">${esc(h.TimeControl)}</span>`:'';
 const dt=h.Date?`<span class="n">${esc(String(h.Date).replace(/\./g,'-'))}</span>`:'';
 // The separator is glued to the field before it, so a wrap can never leave a bare bullet at the
 // start of the second line ("· 600+0 · 2026-12-13").
 const meta=[P.open?`<span class="op">${esc(P.open)}</span>`:'',tc,dt].filter(Boolean).join('\u00a0\u00b7 ');
 const res=h.Result||'*';
 let v='',k='d',g='=';
 if(ms){const won=(ms==='w'&&res==='1-0')||(ms==='b'&&res==='0-1');
  if(res==='1/2-1/2'){v=L('تعادل','Draw');k='d';g='='}
  else if(won){v=L('فزت','Won');k='w';g='✓'}
  else{v=L('خسرت','Lost');k='l';g='✕'}}
 // White is named first and the pair reads left to right in both languages: it is the board's own
 // order, and in an Arabic paragraph the two isolated names swapped and put White second. The meta
 // line is a set of values for the same reason, and the result sits at the end of the names line
 // instead of alone at the far edge of the row.
 $('#gh').innerHTML=`<div><div class="gvp"><span dir="ltr">${who('w')}${side('w')} · ${who('b')}${side('b')}</span>`+
  `<span class="ghres" style="font-size:15px">${v?`<span class="${k}">${g} ${v}</span> · `:''}<span class="n">${esc(res)}</span></span></div>`+
  `${meta?`<div class="sm" dir="ltr">${meta}</div>`:''}</div>`;
}

function bestTail(c){
 // The engine's first choice for the position on the board, in the plate of the side to move.
 // One source for it: the same pv the expected-line chips read, so the two cannot disagree.
 if(EX.on||vr||!P||!EV||!EV[cur]||!EV[cur][0])return '';
 const pv=EV[cur][0].pv;if(!pv.length)return '';
 const san=sanOf(cur,pv[0]);if(!san)return '';
 return `<span class="bt">${L('الأفضل','Best')} <b>${fig(san,c)}</b></span>`}
function nameRows(){
 // The design puts the players in the header, not in plates beside the board, so the plates the
 // old frame drew are gone. Kept as a no-op for the callers that still ask for them.
 if(!$('#ntop'))return;}

/* ---------- the game screen: why this block stays whole ----------
   The game screen is board(), renderGameAll() and its five renderers, mv(), the explorer panel and
   the engine client. They are not layered, they are one state machine with two clocks, and every
   cut I tried moved a pixel or a frame:

   - Shared mutable state with no owner: P (the parsed game), R (the judged rows), cur, EV (the
     running evaluation), GRPTS/GRN (the graph's points), EX (the explorer), BV (the board editor)
     and the engine POOL are all written by several of these functions. Board reads EV and R; the
     graph reads EV and GRPTS; the summary reads R and EV; mv() writes cur and then calls board(),
     the summary and the graph in that order.
   - Ordering is the contract. mv() draws in a fixed sequence and the summary's count-up reads the
     row the board just selected. Moving a renderer into another module made the sequence implicit
     and the summary animated a stale row for half a frame.
   - Two clocks: the engine answers on its own schedule, and app/js/main.js polls the DOM every
     400 ms to catch a changed view or move list. A renderer in a module cannot see the poll, so it
     ran before the engine had answered and the game drew a third of a frame early.

   A real separation needs the state moved into the store first (P, R, cur, EV, EX, BV, the pool),
   with the renderers subscribing instead of being called in order, and the poll replaced by those
   notifications. That is a change of architecture, not a file move, and it cannot be verified by
   pixels alone. Until it is done, the block stays in one file where its order is visible. */
function board(anim){
 if(EX.on){EX.render(anim);return}
 const V=vr,fen=V?V.fens[V.k]:P.fens[cur],end=!V&&cur===P.moves.length?outcome():null,gr=fenGrid(fen);
 const lm=V?V.ms[V.k-1]:cur?P.moves[cur-1]:null,r=!V&&cur?R[cur-1]:null,K=end&&end.w?kingsOf(gr):null;
 drawBoard($('#bd1'),{grid:gr,flip,lm,check:boardStatus(fen).check,an:AN,badge:r&&lm?{sq:lm.to,k:r.k}:null,end:K?{ws:K.w,bs:K.b,w:end.w,k:end.k}:null,arrow:V||!EV[cur][0].pv[0]||cur>=P.moves.length?null:EV[cur][0].pv[0]});
 setEval($('#bw1'),EV[V?V.bi:cur][0].cp,flip);
 // The line under the board: the move you are on and what the engine thought of it.
 {const ln=$('#gvmv');if(ln){const rr=cur?R[cur-1]:null,cp2=EV[V?V.bi:cur][0].cp;
  ln.innerHTML=cur?`${L('النقلة','Move')} <span class="n">${pnum(cur-1)}</span> <b class="n">${esc(P.moves[cur-1].san)}</b>${rr?' '+bdg(rr.k):''} · ${L('التقييم','Eval')} <span class="n">${evTxt(cp2)}</span>`
   :`<span class="mu">${L('الوضع الابتدائي','Starting position')}</span>`}}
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
    const room=a.height-parseFloat(cs.paddingTop||0)-parseFloat(cs.paddingBottom||0);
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
    if(!wide&&innerWidth>860){const nv=$('#appnav'),sc=/** @type {HTMLElement} */ (document.querySelector('.view.on')),top=a.top+(window.scrollY||0)+(sc?sc.scrollTop:0);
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
  CLUI.fitBoard=fit;
  if(!CLUI.fitOn){CLUI.fitOn=1;addEventListener('resize',()=>{try{window.CLUI.fitBoard()}catch(e){}})}}
  fit();requestAnimationFrame(fit)}
 nameRows();graph();chips();hl()}
function hl(){$$('#p-mv [data-i],#p-mis [data-i],#fl [data-i]').forEach(b=>b.classList.toggle('on',+b.dataset.i===cur));
 const bx=$('#p-mv'),on=bx&&bx.querySelector('button.on');if(on&&!bx.hidden){const o=on.offsetTop;if(o<bx.scrollTop||o+on.offsetHeight>bx.scrollTop+bx.clientHeight)bx.scrollTop=o-bx.clientHeight/2}}
function chips(){const e=$('#ln');if(EX.on)return;if(!LN){e.innerHTML='';return}
 e.innerHTML=`<div class="lb"><span>${LN.alt?L('الأفضل كان','Best was'):L('الخط المتوقع','Expected line')} — ${L('اضغط على أي حركة','tap any move')}</span><button class="btn sm${vr?'':' on'}" data-var="0">${ic('undo-2')} ${L('اللعبة','Game')}</button></div><div class="ch">${LN.sans.map((s,i)=>`<button class="btn sm${vr&&vr.k===i+1?' on':''}" data-var="${i+1}">${fig(s,LN.cols[i],LN.nums[i])}</button>`).join('')}</div>`}
function graph(){
 const N=Math.max(1,EV.length-1);
 // White's winning chances at every position, so the area above the middle line is
 // White's advantage and the area below it is Black's.
 const w=i=>{const l=EV[i]&&EV[i][0];if(!l)return 50;return winPct(l.cp)};
 const M=64,H=128;
 // The curve keeps a margin inside the plot at both ends. It used to run from x=0 to x=600, so
 // the first and last point sat on the plot's own edge: the turning-point band, its line and its
 // dot were drawn centred there and the plot's clip cut them in half, which read as a red line
 // running into the card's edge. The margin is in the plot's units (16 of 600) and is wide enough
 // for the band and the dot, so every mark is whole wherever the game turned.
 const PX=16;
 const pts=EV.map((l,i)=>[+(PX+(i/N)*(600-2*PX)).toFixed(1),+(M-(w(i)-50)*1.05).toFixed(1)]);
 const line=pts.map(p=>p[0]+' '+p[1]).join('L');
 const now=pts[Math.max(0,Math.min(pts.length-1,cur))];
 GRN=N;GRPTS=pts;
 const g=$('#gr');
 if(g&&!g._h){g._h=1;const idx=e=>{const r=g.getBoundingClientRect();const u=(e.clientX-r.left)/r.width*600;
   return Math.round(Math.max(0,Math.min(1,(u-PX)/(600-2*PX)))*GRN)};
  g.addEventListener('mousemove',e=>graphHover(idx(e)));
  g.addEventListener('mouseleave',()=>graphHover(-1))}
 // The moves that decided the game are marked on the curve: swings() has always built them and
 // its markup was dropped on the floor, so the chart was a bare line with no way to see where the
 // game turned. They go in with the curve, under the read-out.
 const marks=swings(pts);
 // Colours come from the theme tokens rather than being baked in here, so a theme
 // switch repaints the graph with the rest of the screen instead of leaving a fill
 // from the other theme sitting on the card.
 $('#gr').innerHTML=
  `<path d="M0 ${M}H600" stroke="rgba(255,255,255,.10)" stroke-width="1" vector-effect="non-scaling-stroke"/>`+
  `<polyline fill="none" stroke="#30D158" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" points="${pts.map(p=>p[0]+','+p[1]).join(' ')}"/>`+
  marks+
  // The dot sits on the curve, but at move 0 the curve starts at x=0 and half the dot hung
  // outside the plot as a stray red tick: it is held inside the box.
  `<circle cx="${Math.max(5,Math.min(595,now[0]))}" cy="${now[1]}" r="4.5" fill="#FF6961"/>`+
  (cur>0?`<text x="${now[0]}" y="${Math.max(12,now[1]-9)}" font-size="10" fill="#9AA89F" text-anchor="middle">${Math.ceil(cur/2)}</text>`:'')+
  `<line id="grhv" x1="0" x2="0" y1="0" y2="${H}" stroke="#30D158" stroke-width="1" opacity=".55" vector-effect="non-scaling-stroke" style="display:none"/>`+
  // The read-out dot starts on the curve's first point rather than at x=0: a circle centred on the
  // plot's edge is half outside it, and it read as a stray red tick on the axis.
  `<circle id="grhd" cx="${Math.max(5,Math.min(595,pts[0]?pts[0][0]:5))}" cy="${M}" r="4.5" fill="#FF6961" style="display:none"/>`;
 // The axis: the two ends of the scale at the side of the plot and the move numbers under it, so
 // the reader knows which way is White and where in the game they are.
 const xa=$('#grx'),ya=$('#gry');
 if(xa){const tot=Math.max(1,R.length);xa.innerHTML=[0,1,2,3,4].map(i=>`<span>${i?Math.round(tot*i/4)||1:L('البداية','start')}</span>`).join('')}
 if(ya)ya.innerHTML=`<span>${L('أبيض','White')}</span><span class="mid">0</span><span>${L('أسود','Black')}</span>`}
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
function mv(i){if(!P||!R)return;if(EX.on){EX.on=false;setRetry(null);EX.note=''}clearAN();const o=cur;setCur(Math.max(0,Math.min(P.moves.length,i)));setViewRow(null);setLine(lineInfo());
 if(cur===o+1){snd(P.moves[cur-1]);sndEnd(cur===P.moves.length?outcome():null,(P.id||'')+'@'+P.moves.length)}board(cur===o+1);markMove();graph();dockState()}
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
 // The design's summary column: the two accuracies, the evaluation curve, one row of verdict
 // counts, then the key moments. Same sources as the move list, so the two cannot disagree.
 const cnt=(c,k)=>R.filter(r=>r.m.color===c&&r.k===k).length;
 const stale=OLDAN,dash='—';
 const top=R.map((r,i)=>[r,i]).filter(x=>x[0].loss>=10).sort((a,b)=>b[0].loss-a[0].loss).slice(0,2);
 const tpi=tpIndex(),km=top.map(x=>x[1]);
 if(tpi>=0&&km.indexOf(tpi)<0)km.push(tpi);
 km.sort((a,b)=>a===tpi?-1:b===tpi?1:R[b].loss-R[a].loss);
 const acc=['w','b'].map(c=>`<div><div class="num n">${stale?dash:accOf(c).toFixed(1)+'%'}</div><div class="sm">${esc(nm(c))} · ${L('الدقة','Accuracy')}</div></div>`).join('');
 // Every verdict the judge can produce, in the app's own order: a tally that leaves one out is a
 // row that does not add up to the number of moves the side played.
 // Each verdict carries the mark the move list and the move rows already use for it: the same
 // round badge, so the tally and the game say the same thing in the same language.
 // Both players, in the shape chess.com uses: a column per player carrying the avatar and the
 // accuracy, then one row per verdict with each player's count on its own side and the mark and
 // label between them. Counting one player's verdicts made the reader do the comparison in their
 // head, which is the one thing this table exists to save.
 const avOf=c=>(P&&P.meta&&P.meta.av&&P.meta.av[c])||null;
 const who=c=>`<div class="vp ${c}">${avatar(nm(c),avOf(c),1)}<span class="vpn"><b class="nm">${esc(nm(c))}</b><span class="sm n">${stale?dash:accOf(c).toFixed(1)+'%'}</span></span></div>`;
 // The row is the mark and the two counts, nothing else: the badge carries the verdict on its
 // own and the names only made the table wide and loud. The names are still there for a screen
 // reader, on the row, in the reader's language.
 // Each row is the mark and the two counts. No label text: the mark carries the verdict, and the
 // names are still on the row for a screen reader. The player who led the row keeps the bright
 // ink and the other drops to the secondary ink, which is a hierarchy and not missing data -
 // measured at 6.16:1 against the card's lightest end, against 13.99:1 for the bright one.
 const counts=`<div class="vhead">${who('w')}<span class="vlab"></span>${who('b')}</div>`
  +ORDER.map(k=>{const w=stale?dash:cnt('w',k),b=stale?dash:cnt('b',k);
    // The verdict's name sits in the badge cell and shows at the compact width, where there is no
    // hover to read the title: nine unlabelled rows asked the reader to know the icons by heart.
    return `<div class="vline" data-cls="${k}" title="${esc(cln(k))} · ${L('اضغط للتصفية','click to filter')}" aria-label="${esc(cln(k))}"><span class="n cw${w>b?' lead':''}">${w}</span><span class="vmid">${bdg(k)}<span class="sm vn">${esc(cln(k))}</span></span><span class="n cb${b>w?' lead':''}">${b}</span></div>`}).join('');
 const rows=stale?`<div class="ro"><div class="fx"><div class="sm">${L('لم يُقيَّم بعد.','Not rated yet.')}</div></div></div>`
  :(km.length?km.map(i=>{const r=R[i],sg=r.m.color==='w'?1:-1;
    const c1=(EV[i+1]&&EV[i+1][0]?EV[i+1][0].cp:0)*sg;
    return `<div class="ro k" data-i="${i+1}"><span class="bdx">${bdg(r.k)}</span><div class="fx"><div class="rl"><span class="n mvstr">${esc(pnum(i))} ${esc(r.m.san)}</span><span class="n ev" style="color:${CL[r.k].c}">${evTxt(c1)}</span><span class="sm lab">${why(i)[0]}</span></div></div><span class="cv">${chev()}</span></div>`}).join('')
   :`<div class="ro"><div class="fx"><div class="sm">${L('لا توجد أخطاء كبيرة، أداء نظيف.','No big mistakes — a clean game.')}</div></div></div>`);
 // The move you are on, said the way the design's evaluation card says it: the move, its
 // verdict, and the engine's own choice for that position.
 const rr=cur?R[cur-1]:null,cpNow=EV[cur]&&EV[cur][0]?EV[cur][0].cp:0;
 const bst=EV[cur]&&EV[cur][0]&&EV[cur][0].pv&&EV[cur][0].pv[0]?sanOf(cur,EV[cur][0].pv[0]):'';
 const evalCard=`<div class="cd" style="display:flex;align-items:center;gap:14px;padding:14px 20px">`+
  (rr?`<span style="width:30px;display:flex;justify-content:center;flex:none">${bdg(rr.k)}</span>`:'')+
  `<div class="fx"><div class="nm op">${cur?`${L('النقلة','Move')} <span class="n">${pnum(cur-1)}</span> <b class="n">${esc(P.moves[cur-1].san)}</b>`:L('تقييم الموضع','Position evaluation')}</div>`+
  `<div class="sm">${rr?cln(rr.k):''}${bst?` · ${L('أفضل نقلة','best')} <b class="n" style="color:#F2F6F3"><bdi dir="ltr">${esc(bst)}</bdi></b>`:''}</div></div>`+
  `<div class="num n" style="font-size:26px">${evTxt(cpNow)}</div></div>`;
 // The two moves that decided it, picked from the same numbers the table uses, but read the way
 // the accuracy code reads a score: clamped, with a mate worth more than any centipawn gain.
 const bw=pickBestWorst(EV,R);
 const bwRow=(i,t,lab)=>{const r=R[i];if(!r)return '';const sg=r.m.color==='w'?1:-1;
  const c1=(EV[i+1]&&EV[i+1][0]?EV[i+1][0].cp:0)*sg;
  return `<div class="ro k" data-i="${i+1}"><span class="bdx">${bdg(r.k)}</span><div class="fx"><div class="rl"><span class="n mvstr">${esc(pnum(i))} ${esc(r.m.san)}</span><span class="n ev" style="color:${CL[r.k].c}">${evTxt(c1)}</span><span class="sm lab">${t} · ${esc(nm(r.m.color))}</span></div></div><span class="cv">${chev()}</span></div>`};
 const bestWorst=(bw.best<0||bw.best===bw.worst)?'':`<div class="gr">${bwRow(bw.best,L('أفضل نقلة','Best move'),'')}${bwRow(bw.worst,L('أسوأ نقلة','Worst move'),'')}</div>`;
 $('#p-sum').innerHTML=oldNote()+
  `<div class="cd grg"><div class="accrow">${acc}</div><div class="tl" style="margin-bottom:6px">${L('منحنى التقييم','Evaluation')}</div><div class="grwrap"><div class="gry" id="gry"></div><div class="grbox"><svg id="gr" preserveAspectRatio="none" viewBox="0 0 600 128"></svg><div class="grtip" id="grtip" hidden></div><div class="grx" id="grx"></div></div></div><div id="swing"></div></div>`+
  `<div class="cd"><div class="hd" style="padding:0 0 8px">${L('التصنيف','Verdicts')}</div><div class="vrow">${counts}</div></div>`+
  evalCard+bestWorst+
  `<div><div class="hd">${L('لحظات حاسمة','Key moments')}</div><div class="gr">${rows}</div></div>`+
  `<div id="lnhost"></div><div id="ln" hidden></div><div id="fl"></div>`;
 graph();flt();
}

function flt(){const e=$('#fl');if(!e)return;if(!CF){e.innerHTML='';return}
 const Ls=R.map((r,i)=>[r,i]).filter(([r])=>r.k===CF.k&&(!CF.s||r.m.color===CF.s));
 e.innerHTML=`<h3 style="margin-top:14px">${bdg(CF.k)}${cln(CF.k)} · ${Ls.length}</h3>`+(Ls.length?`<div class="fl">${Ls.map(([r,i])=>`<button class="btn sm" data-i="${i+1}"><span>${fig(r.m.san,r.m.color,pnum(i))}</span>${r.best&&r.best!==r.m.uci?`<small>${L('الأفضل','Best')}: ${fig(sanOf(i,r.best),r.m.color)}</small>`:''}</button>`).join('')}</div>`:`<p class="mu">${L('لا توجد حركات من هذا النوع.','No moves of this type.')}</p>`);hl()}
// EV[].cp is already White-relative (the server reports every score from White's side), so the
// move list shows it as it is. Flipping it by the side to move made every Black move look like
// the opposite of the White move before it.
const cpWhite=i=>{const l=EV[i+1]&&EV[i+1][0];return l?l.cp:0};
function renderMoves(){
 // The design's moves tab: the evaluation of the position you are on, the engine that produced
 // it, then the move table with the current move lit.
 const ev=EV[cur]&&EV[cur][0]?EV[cur][0].cp:0;
 const l=EV[cur]&&EV[cur][0],best=l&&l.pv&&l.pv[0]?sanOf(cur,l.pv[0]):'';
 const cell=j=>{const r=R[j];if(!r)return `<div class="mc"></div>`;
  return `<div class="mc${cur===j+1?' cur':''}" data-i="${j+1}">${fig(r.m.san,r.m.color)}${bdg(r.k)}</div>`};
 let rows='';
 for(let i=0;i<R.length;i+=2)rows+=`<div class="mv"><span class="mn0 n">${i/2+1}</span>${cell(i)}${cell(i+1)}</div>`;
 $('#p-mv').innerHTML=
  `<div class="cd" style="display:flex;align-items:center;gap:18px;padding:14px 20px"><div><div class="sm">${L('التقييم','Evaluation')}</div><div class="num n" style="font-size:34px">${evTxt(ev)}</div></div>`+
  `<div class="fx sm" style="line-height:1.7">${esc(ENGT||'Stockfish')} · ${L('عمق','depth')} <span class="n">${JUDGE_D||DEPTH}</span><br>${L('أفضل نقلة','Best move')}: <b class="n" style="color:#F2F6F3">${esc(best||'—')}</b></div></div>`+
  `<div class="gr">${rows}</div>`+
  `<div class="sm" style="text-align:center">${L('اضغط أي نقلة للانتقال إليها · السهمان ← → للتنقل','Click any move to jump · arrow keys step')}</div>`;
 markMove();
}

function markMove(){
 const box=$('#p-mv');if(!box)return;
 $$('#p-mv .mc').forEach(b=>b.classList.toggle('cur',+b.dataset.i===cur));
 const on=box.querySelector('.mc.cur');if(on&&box.offsetParent)on.scrollIntoView({block:'nearest'})}

function misList(){return R.map((r,i)=>i).filter(i=>R[i].loss>=10&&(MS==='both'||R[i].m.color===MS[0]))}
function renderMis(){
 // The design's mistakes tab: one row per mistake, then the training button that turns them
 // into exercises. Both sides, or one side, from the segmented control above the list.
 const Ls=misList();
 const rows=Ls.length?Ls.map(i=>{const r=R[i],m=r.m;
   return `<div class="ro k" data-i="${i+1}"><span style="width:30px;display:flex;justify-content:center;flex:none">${bdg(r.k)}</span><div class="fx"><div class="nm op">${fig(m.san,m.color,pnum(i))}</div><div class="sm">${why(i)[0]}${r.best&&r.best!==m.uci?` · ${L('الأفضل','Best')} ${esc(sanOf(i,r.best))}`:''}</div></div><span class="n" style="color:${CL[r.k].c};font-weight:600">−${r.loss.toFixed(1)}</span><span class="cv">${chev()}</span></div>`}).join('')
  :`<div class="st-in st-left"><div class="tl">${L('لا أخطاء في هذه اللعبة','No mistakes in this game')}</div><div class="sm" style="margin:6px 0 0">${L('لم تخسر أي نقلة ما يكفي ليُحسب خطأً. اللعبة النظيفة نتيجة، لا فراغ.','No move lost enough to count as a mistake. A clean game is a result, not an empty screen.')}</div></div>`;
 // With nothing to train, the card is not a green button with a zero in it: it says so and offers
 // the one thing that would fill it, another game.
 const trainCard=Ls.length
  ? `<button type="button" class="bt pb" data-act="train" style="width:100%;height:44px">${L('تمرّن على أخطائك','Train on your mistakes')} · <span class="n">${Ls.length}</span> ${L('تمارين','exercises')}</button>`
  : `<div class="st-in st-left" style="padding:0"><div class="tl">${L('لا توجد تمارين في هذه اللعبة','No exercises in this game')}</div><div class="sm" style="margin:6px 0 12px">${L('لا توجد نقلة هنا خسرت ما يكفي لتُصبح تمرينًا. حلّل لعبة أخرى وستتحوّل أخطاؤها إلى تمارين.','No move here gave away enough to become an exercise. Analyse another game and its mistakes turn into exercises.')}</div><button type="button" class="bt" data-nav="lib">${ic('library')} ${L('افتح المكتبة','Open the library')}</button></div>`;
 panelEl('mis').innerHTML=
  `<div class="sg" style="align-self:flex-start" id="msseg">${[['both',L('كلاهما','Both')],['w',nm('w')],['b',nm('b')]].map(([v,t])=>`<b data-ms="${v}" class="${MS===v?'s':''}">${esc(t)}</b>`).join('')}</div>`+
  `<div class="gr">${rows}</div>`+trainCard;
}

function renderTools(){
 // The design's tools tab: training first, then the utilities as rows, then the destructive one
 // on its own so it never sits beside a button you meant to press.
 // Training is only offered when this game has exercises: the same dead call to action the
 // mistakes tab used to carry ("Start training", nothing behind it) is gone.
 const nEx=misList().length;
 const trainCard=nEx
  ? `<div class="cd"><div class="tl" style="font-size:17px">${L('تمرّن على أخطائك','Train on your mistakes')}</div>`+
    `<div class="sm" style="margin:4px 0 14px"><span class="n">${nEx}</span> ${L('تمارين من لعبتك هذه. تتحوّل الأخطاء إلى أسئلة.','exercises from this game. Mistakes become questions.')}</div>`+
    `<button type="button" class="bt pb" data-act="train">${L('ابدأ التمرين','Start training')}</button></div>`
  : `<div class="cd"><div class="tl" style="font-size:17px">${L('التمرين','Training')}</div>`+
    `<div class="sm" style="margin:4px 0 12px">${L('هذه اللعبة لا تحتوي على نقلة تستحق التمرين. حلّل لعبة أخرى لتجد تمارين هنا.','This game has no move worth practising. Analyse another game and its exercises appear here.')}</div>`+
    `<button type="button" class="bt" data-nav="lib">${ic('library')} ${L('افتح المكتبة','Open the library')}</button></div>`;
 panelEl('tl').innerHTML=
  trainCard+
  `<div class="gr">`+
  `<div class="ro k" data-act="explore"><div class="fx"><div class="nm">${L('استكشف الموضع','Explore the position')}</div><div class="sm">${L('العب نقلات ضد المحرك من الموضع الحالي','Play moves against the engine from here')}</div></div><span class="cv">${chev()}</span></div>`+
  `<div class="ro k" data-act="tobd"><div class="fx"><div class="nm">${L('افتح في محرر الرقعة','Open in the board editor')}</div><div class="sm">${L('حرّك القطع أو جرّب مواضع','Move pieces or try positions')}</div></div><span class="cv">${chev()}</span></div>`+
  `<div class="ro k" data-act="cpgn"><div class="fx"><div class="nm">${L('انسخ PGN','Copy PGN')}</div><div class="sm">${L('اللعبة بنقلاتها','The game with its moves')}</div></div><span class="cv">${chev()}</span></div>`+
  `<div class="ro k" data-act="cfen"><div class="fx"><div class="nm">${L('انسخ FEN','Copy FEN')}</div><div class="sm">${L('الموضع الحالي على الرقعة','The position on the board')}</div></div><span class="cv">${chev()}</span></div></div>`+
  `<div class="gr"><div class="ro k" data-del="${esc(P.id||'')}"><div class="fx"><div class="l">${L('احذف اللعبة','Delete the game')}</div><div class="sm">${L('تُحذف اللعبة وتحليلها من جهازك','The game and its analysis are removed from your device')}</div></div></div></div>`;
}

// The frame rebuild throws its old right column away, so a panel node can be detached while a
// render is in flight. Hold the node, and if it is ever lost, put a fresh one back in the column:
// a render must never throw because of where the frame put it.
const panelEl=k=>{
 const held=CLUI&&CLUI.panels&&CLUI.panels[k];
 if(held&&held.isConnected)return held;
 let e=$('#p-'+k);
 if(!e){e=document.createElement('div');e.id='p-'+k;e.hidden=true;(/** @type {HTMLElement} */ (document.querySelector('.fgRight'))||/** @type {HTMLElement} */ (document.querySelector('#v-game .gm>.card'))||document.body).appendChild(e)}
 if(CLUI){CLUI.panels=CLUI.panels||{};CLUI.panels[k]=e}
 return e};
// The tab strip is the design's segmented control (.sg b), so the click is delegated: the strip
// is rebuilt with the screen, and the panel it switches is a different node every render.
document.addEventListener('click',e=>{const b=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('#tabs [data-tab]');
 if(!b)return;setTab(b.dataset.tab)});
function setTab(n){setTabValue(n);$$('#tabs b').forEach(b=>b.classList.toggle('s',b.dataset.tab===n));
 ['sum','mv','mis','tl'].forEach(k=>{const p=panelEl(k);if(!p)return;p.hidden=(k!==n);p.style.display=(k===n?'':'none')});if(n==='mv')hl()}

function renderGameAll(){gameHeader();renderSum();renderMoves();renderMis();renderTools();setTab(TAB);board();fitFold()}
/* Narrow widths only: the screen is one scroll container, so its height is set to the gap between
   two cards instead of a fixed slice of the viewport. Nothing is cut in half at rest: the fold lands
   on empty space, and the next card starts whole below it. */
function fitFold(){const v=/** @type {HTMLElement} */ (document.querySelector('#v-game'));if(!v)return;
 if(innerWidth>960){v.style.maxHeight='';return}
 const avail=innerHeight-112,vTop=v.getBoundingClientRect().top,st=v.scrollTop;
 const rel=r=>r.top-vTop+st;
 const cards=[...v.querySelectorAll('#p-sum > *, #p-sum, .gvbody, #tabs, .gvleft > *')];
 if(!cards.length){v.style.maxHeight=avail+'px';return}
 const cands=[];
 cards.forEach(c=>{const r=c.getBoundingClientRect(),t=rel(r),b=t+r.height;if(b>0)cands.push(b);if(t>6)cands.push(t-6)});
 const fit=cands.filter(c=>c>240&&c<=avail).sort((a,b)=>b-a)[0];
 v.style.maxHeight=(fit||avail)+'px'}
addEventListener('resize',()=>{try{fitFold()}catch(e){}});
/* Page screens (settings, home, library, stats) scroll inside the frame. At the compact width
   the bottom bar floats over the page, so the frame's height is set to a gap between two cards
   instead of a fixed slice: the fold lands on empty space, never through a row. */
function fitPage(){const w=/** @type {HTMLElement} */ (document.querySelector('main.wrap')),v=/** @type {HTMLElement} */ (document.querySelector('main > section.view:not([hidden])'));
 if(!w||!v)return;
 const compact=innerWidth<=759;
 // At the compact width the wrap starts at the top of the window: the 36px title bar is not above
 // it, so subtracting it here took 36px of page height that nothing occupied, and the game screen
 // spent it on empty space while its transport sat under the fold. Only the floating bottom bar is
 // reserved there, which the wrap's own padding already does.
 const avail=compact?innerHeight-76:innerHeight-36,top=w.getBoundingClientRect().top+w.scrollTop;
 if(!compact&&v.scrollHeight<=avail+2){w.style.height='';return}
 // The free board is a board and a panel, not a stack of rows: a fold between two cards would
 // have to cut through the board, so the frame takes the whole gap instead.
 if(v.id==='v-board'){w.style.height=avail+'px';return}
 // The frame is the space between the header and the bottom bar, and nothing else. It used to
 // snap to the nearest card edge below the fold, which left the last card clipped by the frame
 // and a band of dead space above the bar at 420. Content taller than the frame scrolls inside it.
 w.style.height=avail+'px'}
addEventListener('resize',()=>{try{fitPage()}catch(e){}try{if(typeof VIEW!=='undefined'&&VIEW==='lib')renderLib()}catch(e){}});
/* retry */
function startRetry(list){if(!list.length){toast(L('لا توجد أخطاء للتمرّن عليها','No mistakes to train on'));return}setRetry({L:list,k:-1,verdict:null});nextRetry()}
function nextRetry(){RT.k++;RT.verdict=null;EX.lock=false;if(RT.k>=RT.L.length){setRetry(null);EX.on=false;EX.note='';board();toast(L('أكملت كل التمارين','All exercises done'));sfx('ok');return}
 const i=RT.L[RT.k],r=R[i];setCur(i);setViewRow(null);setFlip(r.m.color==='b');EX.start(P.fens[i]);
 EX.note=`<b>${esc(nm(r.m.color))} ${L('لعب','played')} ${fig(r.m.san,r.m.color)}</b> (${cln(r.k)}). ${L('اعثر على الحركة الأفضل!','Find the better move!')}`;EX.render()}
async function retryCheck(m){const i=RT.L[RT.k],r=R[i],u=m.from+m.to+(m.promotion||''),sg=r.m.color==='w'?1:-1,fen=EX.fen,tk=RT.k;
 let ok=u===r.best,loss=0;
 if(!ok){EX.note=`<span class="dlgsp"></span> ${L('يتم تقييم حركتك…','Checking your move…')}`;EX.render();try{await ensureEngine();const A=await an(POOL[0],fen,Math.min(DEPTH,16),900);loss=wpf(EV[i][0].cp*sg)-wpf(A[0].cp*sg);ok=loss<5}catch(e){}}
 if(!RT||RT.k!==tk)return;
 if(ok){sfx('ok');RT.verdict='yes';EX.lock=true;EX.note=`<b class="ok">${ic('check')} ${fig(m.san,m.color)} ${u===r.best?L('هي الأفضل!','is the best move!'):L('حركة جيدة','is a good move')}</b>`;EX.lines=null;EX.render()}
 else{sfx('bad');RT.verdict='no';EX.lock=true;EX.lines=null;EX.note=`<b class="err">${ic('x')} ${fig(m.san,m.color)} ${L('غير كافية','is not enough')} (−${loss.toFixed(0)}%).</b> <span class="mu">${L('حاول مرة أخرى من بداية الوضع.','Try again from the position.')}</span>`;EX.render()}}
function retryAgain(){if(!RT)return;const i=RT.L[RT.k],r=R[i];RT.verdict=null;EX.lock=false;EX.hist=[];EX.fen=EX.fen0;EX.lm=null;EX.sel=null;EX.lines=null;EX.cp=null;EX.status='';
 EX.note=`<b>${esc(nm(r.m.color))} ${L('لعب','played')} ${fig(r.m.san,r.m.color)}</b> (${cln(r.k)}). ${L('اعثر على الحركة الأفضل!','Find the better move!')}`;EX.render();EX.analyze()}
function retryHint(){const i=RT.L[RT.k];EX.note=`${ic('lightbulb')} ${L('الحل','Solution')}: ${fig(sanOf(i,R[i].best),R[i].m.color)}<br><span class="mu">${why(i)[0]}</span>`;EX.render()}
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
 let p;try{p=parse(txt)}catch(e){
  // The message belongs to the paste card, so the card is opened for it: the dialog closes before
  // the analyse button is clicked, and a refusal inside a collapsed card is no message at all.
  const card=$('#pgnc');if(card)card.hidden=false;
  msg.className='err';msg.textContent=e.message;msg.scrollIntoView({block:'nearest'});return}
 p.meta=meta||{};
 busy=true;ERRS.length=0;$('#go').disabled=true;impLock(true);pbShow();document.body.classList.add('analysing');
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
 try{msg.innerHTML=`<span class="dlgsp"></span> ${L('يتم تجهيز المحرك…','Starting engine…')}`;await ensureEngine();
  if(tk.stop)throw CANC();
  const d=KIND==='native'?+$('#dp').value:Math.min(+$('#dp').value,KIND==='asm'?10:18);setDepth(d);JUDGE_D=0;
  // A budget per position is not a budget per game: at Deep, a 120-move game is 240 positions
  // and would run for over ten minutes. The whole first pass gets a wall clock, and a long game
  // searches each position for less time rather than the analysis being cut off half way.
  // 25 minutes, not 8: at 480000 the cap divided a 40-move game down to 5.9s a move, so Max
  // (15s) was silently 6s on any real game. The cap still stops a 300-position game running
  // for an hour, but it no longer binds before the per-move budget does.
  const GAME_CAP=1500000;
  // The floor matters as much as the cap: a 300-position game used to be searched at 600 ms a
  // position, and a long one at 120 ms, which is not an analysis of anything.
  const mt=KIND==='native'?Math.max(400,Math.min(BUDGET[d]||1500,Math.round(GAME_CAP/Math.max(1,p.fens.length)))):0;
  prog(0,p.fens.length);
  let ev=await analyzeAll(p.fens,d,n=>{pi.style.width=(n/p.fens.length*100)+'%';prog(n,p.fens.length);ANST={n,tot:p.fens.length};syncHomeState()},tk,mt,p.moves);
  if(tk.stop)throw CANC();
  // Second pass. The quick search is good enough to draw an eval bar, but a label is a claim
  // about the move, so every verdict that lands near a boundary, and every candidate for
  // "great", is searched again at a fixed deeper depth before it is shown.
  // The double-check searched at 24 whatever the main pass was, so at Max it re-checked the
// flagged moves at a shallower depth than the numbers it was checking. It goes deeper, capped
// at the engine's own ceiling, and never below d.
// The re-check asked for d+4 in a flat 2.5s, so at Max it searched depth 30 with a 2.5s clock,
// reached about 22 and re-checked the verdicts shallower than the pass that produced them. The
// time comes from the same table as the main pass now: at Max the re-check gets 15s for 30.
const deeper=KIND==='native'?Math.min(30,Math.max(20,d+4)):Math.min(20,d+2),VBUD=BUDGET[d]||2500;
  setGame(p);setEV(ev);evaluate();                      // provisional, used only to pick what to re-check
  const flagged=flagForDeep(p,ev,R);
  if(flagged.length){
   const t2=$('#ptitle'),m2=$('#pmeta');
   if(t2)t2.textContent=L('يتم التدقيق','Double-checking');
   JUDGE_D=deeper;
   ev=await verifyMoves(p,ev,deeper,flagged,tk,(n,tot)=>{
    if(m2)m2.textContent=L('نقلة '+n+' من '+tot,'move '+n+' of '+tot);
    pi.style.width=(n/tot*100)+'%'},vBudget(),vCap());
   if(tk.stop)throw CANC()}
  setGame(p);P.pgn=txt;setEV(ev);evaluate();await saveGame(txt);msg.textContent='';OLDAN=false;openGameView()}
 catch(e){
  if(e.code==='aborted'){msg.className='mu';msg.textContent=L('أُلغي التحليل.','Analysis cancelled.')}
  else{msg.className='err';msg.textContent=L('حدث خطأ: ','Error: ')+desc(e)+(ERRS.length?' ['+ERRS.join(' | ')+']':'')}}
 finally{busy=false;ANST=null;$('#go').disabled=false;impLock(false);pbHide();pi.style.width='0';document.body.classList.remove('analysing');if(ABORT===tk)ABORT=null;syncHomeState()}}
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
/* ---------- the Game destination ----------
   The design's nav has a Game item, but a game here is a drill-down from the library, not a
   route of its own. So the item reopens the last game you opened, and while there is none it is
   marked disabled and says why rather than doing nothing. */
const lastGameId=()=>{try{return localStorage.getItem('cl.last')||''}catch(e){return ''}};
function syncNavGame(){const g=$('#navgame');if(!g)return;
 const id=lastGameId(),has=!!(id&&DB.games&&DB.games.find(x=>x.id===id));
 g.setAttribute('aria-disabled',has?'false':'true');
 g.title=has?L('افتح آخر لعبة فتحتها','Open the last game you opened'):L('افتح لعبة من المكتبة أولًا','Open a game from your library first')}
function setLastGame(id){try{localStorage.setItem('cl.last',id)}catch(e){}syncNavGame()}
function openLastGame(){const id=lastGameId(),e=id&&DB.games&&DB.games.find(x=>x.id===id);
 if(!e){toast(L('افتح لعبة من المكتبة أولًا.','Open a game from your library first.'));return}
 openEntry(e.id)}
function openGameView(){setCur(0);setViewRow(null);setLine(null);setConfirm(null);EX.on=false;setRetry(null);EX.note='';const s=mySide();setMineSide(s||'both');setFlip(s==='b');setTabValue('sum');route('game');renderGameAll();mv(0)}
async function openEntry(id){const e=DB.games.find(x=>x.id===id);if(!e)return;
 setLastGame(id);
 // The library index carries no PGN and no evals, so a game's body is fetched the first time it
 // is opened and kept in memory after that.
 if(!e.pgn){try{const full=await api('/api/game?id='+encodeURIComponent(id));if(!full||!full.pgn)throw new Error('empty');Object.assign(e,full)}catch(x){toast(L('تعذّر جلب اللعبة','Could not load this game'));return}}
 try{setGame(parse(e.pgn));P.pgn=e.pgn;P.meta=e.meta||{};setEV(e.ev);if(e.pm)EV.forEach((l,i)=>{if(l&&e.pm[i]!=null)l.played=e.pm[i]});setDepth(e.d||DEPTH);evaluate();OLDAN=!(e.v>=4&&e.pm&&e.pm.some(x=>x!=null));openGameView()}catch(x){toast(L('هذه اللعبة لا تُفتح','This game cannot be opened'))}}
/* ---------- home: recent / library cards ---------- */
// Newest first, by the time it was saved, then by the game's own date. The store appends, so
// without this the card you just analysed lands at the bottom of the library.
const byNewest=(a,b)=>(b.t||0)-(a.t||0)||String(b.date||'').localeCompare(String(a.date||''));
const MONTHS=[['يناير','Jan'],['فبراير','Feb'],['مارس','Mar'],['أبريل','Apr'],['مايو','May'],['يونيو','Jun'],
 ['يوليو','Jul'],['أغسطس','Aug'],['سبتمبر','Sep'],['أكتوبر','Oct'],['نوفمبر','Nov'],['ديسمبر','Dec']];
// PGN writes its date as 2026.10.12, which is a database value, not a date. Say the month.
function fmtDate(v,short){const m=String(v||'').match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})/);if(!m)return v||'';
 const y=+m[1],mo=+m[2],d=+m[3];if(!(mo>=1&&mo<=12&&d>=1&&d<=31))return v||'';const nm=MONTHS[mo-1];
 // A narrow row has no room for the year, and an ellipsis landing inside it reads as broken.
 if(short)return L(`${d} ${nm[0]}`,`${d} ${nm[1]}`);
 return L(`${d} ${nm[0]} ${y}`,`${d} ${nm[1]} ${y}`)}
/* A restored game can carry its accuracy as one number (older backups) or as the pair the card
 draws; reading e.S.aw straight threw on the first kind and took the whole library list with it.
 The reader is in stats.js, next to the figures that use it too. */
const cardAcc=CLStats.accuracyOf;
const cardPct=v=>v==null?'—':Math.round(v)+'%';
const RESBADGE={w:['✓','كسبت','Won'],l:['✕','خسرت','Lost'],d:['=','تعادل','Draw']};
const accColor=v=>v==null?'#9AA89F':(v>=80?'#30D158':(v>=65?'#FF9F0A':'#FF453A'));
/* The design's "recent analyses" card: a 64px accuracy ring, the opponent, your accuracy, and
   the result. Every figure comes from the stored analysis, never from a placeholder. */
const entryCard=(e,del)=>{
 const a=cardAcc(e)||[],W=(e.w||'').toLowerCase(),B=(e.b||'').toLowerCase();
 const mine=(SET.me.c&&W===SET.me.c.toLowerCase())?'w':((SET.me.l&&B===SET.me.l.toLowerCase())?'b':(SET.me.c&&B===SET.me.c.toLowerCase()?'b':(SET.me.l&&W===SET.me.l.toLowerCase()?'w':null)));
 const side=mine||'w',pct=a[side==='w'?0:1],opp=side==='w'?e.b:e.w;
 let r='d';if(e.res==='1-0')r=side==='w'?'w':'l';else if(e.res==='0-1')r=side==='b'?'w':'l';
 const bd=RESBADGE[r],v=pct==null?null:Math.round(pct*10)/10,C=2*Math.PI*25.6,dash=(v==null?0:v/100*C).toFixed(1);
 const ring=`<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="25.6" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="7"/><circle cx="32" cy="32" r="25.6" fill="none" stroke="${accColor(v)}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${dash} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="14" font-weight="700" fill="#F2F6F3">${v==null?'—':Math.round(v)}</text></svg>`;
 // The ring carries the number and the line under the name says which game it was: the card used
 // to repeat "Your accuracy" and the same percentage a second time, an inch under the first.
 const dt=fmtDate(e.date,true);
 const sub=[side==='w'?L('بالأبيض','as White'):L('بالأسود','as Black'),dt].filter(Boolean).join(' · ');
 return `<div class="cd acc-card${del?' hasdel':''}"><button type="button" class="acc-open" data-open="${esc(e.id)}">${ring}<span class="fx"><span class="nm">${esc(opp||'?')}</span><span class="sm">${esc(sub)}</span></span><span class="rs ${r}">${bd[0]} ${L(bd[1],bd[2])}</span></button>${del?`<button type="button" class="btn sm ic acc-del" data-del="${esc(e.id)}" title="${L('حذف','Delete')}">${ic('trash-2')}</button>`:''}</div>`};
// One empty state everywhere: icon, headline, one line of why, and the action that fills it.
// The import card is empty until a username is searched: say so instead of leaving a hole.
/* The design's empty state (screens/States.png, "فاضي"): a card with a headline, one line, and
   the action that fills it. Shown wherever the app would otherwise draw a blank region. */
function stateEmpty(title,line,action){return `<div class="cd st-card"><div class="st-in"><div class="tl">${title}</div><div class="sm">${line}</div>${action||''}</div></div>`}
/* One body, four states, all driven by the app's own state: analyzing, fetched games, or the
   design's empty card. Nothing here is a picture of a state the app is not in. */
function syncHomeState(){const g=$('#gl');if(!g)return;
 if(busy){const n=ANST?ANST.n:0,tot=ANST?ANST.tot:0,pc=tot?Math.round(n/tot*100):0;
  const head=tot?L('جارٍ تحليل النقلة <span class="n">'+n+'</span> من <span class="n">'+tot+'</span>','Analyzing move <span class="n">'+n+'</span> of <span class="n">'+tot+'</span>'):L('جارٍ تحليل اللعبة…','Analyzing the game…');
  g.innerHTML=`<div class="cd st-card"><div class="st-in st-left"><div class="tl">${head}</div><div class="st-bar"><i style="width:${pc}%"></i></div><div class="sm">${L('عمق','Depth')} <span class="n">${DEPTH}</span></div><div class="sm st-gap">${L('يمكنك تصفّح النقلات المكتملة الآن.','You can look through the moves that are done so far.')}</div><button type="button" class="bt" id="ststop">${L('إيقاف التحليل','Stop the analysis')}</button></div></div>`;return}
 if(IG.length){renderGames();return}
 renderImportHint()}
function renderImportHint(){const g=$('#gl');if(!g||IG.length||busy)return;
 // Saved analyses are the screen's content: with any in the library the "nothing analyzed yet"
 // card is a lie, so it is only drawn when the library really is empty.
 if(DB.games&&DB.games.length){if(g.querySelector('.st-card'))g.innerHTML='';return}
 g.innerHTML=stateEmpty(L('لم تحلّل أي لعبة بعد','Nothing analyzed yet'),
  L('استورد ألعابك من Chess.com أو Lichess، أو الصق PGN، وسيظهر تحليلها هنا.','Pull your games from Chess.com or Lichess, or paste a PGN, and the analysis shows up here.'),
  `<button type="button" class="bt pb" id="stgo">${L('استورد ألعابك','Import your games')}</button>`)}
const emptyBox=(i,title,line,action)=>`<div class="empty"><div class="eic">${ic(i)}</div><b>${title}</b>${line?`<p>${line}</p>`:''}${action||''}</div>`;
function renderRecent(){const a=DB.games.slice().sort(byNewest).slice(0,6),w=$('#recent'),bx=w&&w.parentElement;
 if(w)w.innerHTML=a.length?a.map(e=>entryCard(e)).join(''):'';
 if(bx)bx.hidden=!a.length;
 if(!a.length)renderImportHint();setTimeout(()=>{try{fitPage()}catch(e){}},60);
 if(CLUI.decoRecent)try{CLUI.decoRecent()}catch(e){}}
// The 4.0.0 header carries its own game count. It used to be read once from a selector that
// matches nothing, so it said "0 games" above six rows and never moved after an import.
function syncLibCount(n){const c=/** @type {HTMLElement} */ (document.querySelector('#v-lib .fgHead .c'));if(!c)return;
 const en=n+' game'+(n===1?'':'s'), ar=CNTn(n,'لعبة واحدة','لعبتين','# ألعاب','# لعبة');
 c.setAttribute('data-en',en);c.setAttribute('data-ar',ar);c.setAttribute('data-cen',en);c.setAttribute('data-car',ar)}
/* A library of a few thousand games used to draw a card for every one of them on every visit and
 on every keystroke in the search box: 2000 cards, 38,000 elements, 184ms per render here and
 several times that on a slow machine. The list now draws a page of cards and offers the rest. */
let LIBWIN=60,LIBQ='';
// What the library had to do to itself to open (rebuilt list, moved-aside file, unreadable key).
// Silence here reads as "my games are gone", so every one of these says what happened.
const STORE_NOTICE={
 key_unreadable:['تعذّر على البرنامج قراءة مفتاح المكتبة. الألعاب كما هي، لكن لن يُحفظ أي تغيير جديد.','The app cannot read the library key. The games are untouched, but nothing new will be saved.'],
 key_os_locked:['مفتاح المكتبة محمي بخزنة مفاتيح جهاز آخر، فلا يمكن فتحه هنا. الألعاب كما هي ولن يُحفظ أي تغيير جديد.','The library key is protected by another machine\'s credential store, so it cannot be opened here. The games are untouched, but nothing new will be saved.'],
 pruned:n=>CNTn(n,'حُذف صف واحد من القائمة لأن ملفه غير موجود.','حُذف صفان من القائمة لأن ملفيهما غير موجودين.','حُذفت # صفوف من القائمة لأن ملفاتها غير موجودة.','حُذف # صف من القائمة لأن ملفه غير موجود.'),
 moved_aside:['تعذّر فكّ تشفير المكتبة فنُقلت جانبًا. الألعاب القديمة لا تزال موجودة على الجهاز.','The library could not be decrypted and was moved aside. The old games are still on this computer.'],
 restored_backup:['استُعيدت المكتبة من النسخة الاحتياطية.','The library was restored from its backup.'],
 index_rebuilt:['أُعيد بناء قائمة المكتبة من الألعاب المحفوظة.','The library list was rebuilt from the saved games.'],
 index_backup:['استُعيدت قائمة المكتبة من النسخة الاحتياطية.','The library list was restored from its backup.'],
 index_unreadable:['قائمة المكتبة غير مقروءة.','The library list could not be read.'],
 read_failed:['المكتبة غير مقروءة، فلن يُحفظ أي تغيير.','The library could not be read, so nothing new will be saved.'],
 settings_unreadable:['الإعدادات غير مقروءة، فأُعيدت القيم الافتراضية.','The settings could not be read, so they are back at their defaults.'],
 renamed:n=>CNTn(n,
  'لعبة واحدة كان معرّفها غير صالح فتم تغييره.','لعبتان كان معرّفهما غير صالح فتم تغييره.',
  '# ألعاب كانت معرّفاتها غير صالحة فتم تغييرها.','# لعبة كانت معرّفاتها غير صالحة فتم تغييرها.'),
 partial:n=>CNTn(n,
  'تعذّر نقل لعبة واحدة إلى الشكل الجديد، والملف القديم كما هو.','تعذّر نقل لعبتين إلى الشكل الجديد، والملف القديم كما هو.',
  'تعذّر نقل # ألعاب إلى الشكل الجديد، والملف القديم كما هو.','تعذّر نقل # لعبة إلى الشكل الجديد، والملف القديم كما هو.')};
// A count in the notice has to be said the way the language says it: one, two, 3-10, 11+.
const STORE_EN={pruned:n=>n===1?'1 row in the library list had no game file behind it and was removed.':n+' rows in the library list had no game file behind them and were removed.',
 renamed:n=>n===1?'1 game had an id this version cannot use and was given a new one.':n+' games had ids this version cannot use and were given new ones.',
 partial:n=>n===1?'1 game could not be moved to the new layout; the old file is untouched.':n+' games could not be moved to the new layout; the old file is untouched.'};
function drawNotice(){const box=$('#libnotice');if(!box)return;
 const n=DB.notice, t=n&&STORE_NOTICE[n.code];
 if(!t){box.hidden=true;box.innerHTML='';return}
 const ar=typeof t==='function'?t(n.n||0):t[0];
 const en=typeof t==='function'?(STORE_EN[n.code]||t)(n.n||0):t[1];
 box.innerHTML=`<svg class="i"><use href="#i-triangle-alert"/></svg><div>${esc(L(ar,en))}</div>`
  +(DB.writable===false?`<button type="button" class="btn sm" data-newlib="1">${L('ابدأ مكتبة جديدة','Start a new library')}</button>`:'');
 box.hidden=false;
 const nb=box.querySelector('[data-newlib]');if(nb)nb.addEventListener('click',()=>askNewLibrary(nb))}
/* The way out of a library this machine cannot open. The files are moved into a folder beside the
   library, not deleted, so nothing is lost if the machine that made them comes back. Two clicks,
   the same as deleting, because the app comes up empty afterwards. */
// The sentence that says where the games are about to go. The path is its own element, isolated
// left-to-right, because a folder path inside an Arabic sentence scrambles its slashes otherwise.
function newLibWhere(where){
 const ar=SET.lang==='ar';
 // Its own row, whatever the box around it lays out with: the notice is a flex row, so the sentence
 // takes a full-width basis instead of squeezing in beside the button.
 const line=document.createElement('div');line.dataset.newlibpath='1';line.className='mu';
 line.style.cssText='flex-basis:100%;width:100%;margin:8px 0 0;font-size:12px;line-height:1.5';
 line.append(document.createTextNode(ar?'ستُنقل المكتبة الحالية كلها إلى ':'Your whole library will be moved to '));
 // The path is one left-to-right block of its own inside the sentence: inline-block so it can wrap
 // at 420px, and isolated so an Arabic sentence around it cannot reorder the segments of the path.
 const path_=document.createElement('span');path_.dir='ltr';
 path_.style.cssText='display:inline-block;max-width:100%;unicode-bidi:isolate;font-family:ui-monospace,monospace;overflow-wrap:anywhere';
 path_.textContent=where||(ar?'مجلد بجانب المكتبة':'a folder beside the library');
 line.append(path_,document.createTextNode(ar?' ولا يُحذف منها شيء.':' and nothing in it is deleted.'));
 return line}
async function askNewLibrary(btn){
 const was=btn.parentNode&&btn.parentNode.querySelector('[data-newlibpath]');if(was)was.remove();
 if(!btn.dataset.sure){
  // The folder is asked for and named here, before the click that moves anything, and the server
  // uses the same name when it comes: what the second click is about to do is on screen first.
  let where='';
  try{where=(await store.previewSetAside()).asidePath}catch(e){/* the sentence still names a folder */}
  btn.dataset.sure='1';btn.textContent=L('متأكد؟ اضغط مرة أخرى','Sure? Click again');
  // Below the whole notice rather than inside it: the notice is a narrow row at 420px, and a folder
  // path in a column that narrow comes out as five fragments.
  const holder=btn.closest('#libnotice')||btn;
  holder.insertAdjacentElement('afterend',newLibWhere(where));return}
 try{const r=await store.setAside();toast(L('احتُفظت المكتبة القديمة في '+(r.asidePath||r.aside)+' وبدأت مكتبة جديدة.','The old library is kept in '+(r.asidePath||r.aside)+' and a new one has started.'));location.reload()}
 catch(e){toast(L('تعذّر بدء مكتبة جديدة','Could not start a new library'))}}
/* ---------- the library ----------
   One row per saved game, grouped by the week it was played, the way the design lays the
   library out. Every value on the row is one the app already stores: the two names and their
   ratings, the result, the date, the opening, and the accuracy the analysis produced. */
function libDate(e){
 const m=String(e.date||'').replace(/[.\/]/g,'-').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
 if(m)return new Date(+m[1],+m[2]-1,+m[3]);
 if(e.t)return new Date(e.t);
 return null;
}
// Monday of the week a game belongs to, as a sortable key.
function libWeek(e){
 const d=libDate(e);if(!d)return 'old';
 const mon=new Date(d.getTime());mon.setHours(0,0,0,0);
 mon.setDate(mon.getDate()-((mon.getDay()+6)%7));
 return mon.getFullYear()+'-'+String(mon.getMonth()+1).padStart(2,'0')+'-'+String(mon.getDate()).padStart(2,'0');
}
const libMe=()=>[SET.me.c,SET.me.l].filter(Boolean).map(x=>String(x).toLowerCase());
function libSide(e){const me=libMe(),w=String(e.w||'').toLowerCase(),b=String(e.b||'').toLowerCase();
 if(me.includes(w))return 'w';if(me.includes(b))return 'b';
 // With no username set the row still knows which side was yours: the game was saved with it.
 if(e.me==='w'||e.me==='b')return e.me;
 return null}
// The saved meta does not always carry the time control; the PGN header always does.
function tcOf(e){
 const m=/\[TimeControl "([^"]+)"\]/.exec(e.pgn||'');
 if(!m)return '';
 const v=m[1],t=/^(\d+)\+(\d+)$/.exec(v);
 if(!t)return v==='-'?'':v;
 const base=+t[1],inc=+t[2];
 return base%60===0?`${base/60}+${inc}`:`${base}+${inc}`;
}
function libRow(e){
 const c=libSide(e),res=String(e.res||'');
 const won=(res==='1-0'&&c==='w')||(res==='0-1'&&c==='b');
 const lost=(res==='1-0'&&c==='b')||(res==='0-1'&&c==='w');
 const draw=/^1\/2|^½/.test(res);
 const badge=won?`<span class="rs w">✓ ${L('كسبت','Won')}</span>`
  :lost?`<span class="rs l">✕ ${L('خسرت','Lost')}</span>`
  :draw?`<span class="rs d">= ${L('تعادل','Draw')}</span>`
  :`<span class="rs mu">${esc(res||'—')}</span>`;
 const opp=c==='w'?e.b:c==='b'?e.w:'';
 const nm=opp?esc(opp):`${esc(e.w||'?')} ${L('ضد','vs')} ${esc(e.b||'?')}`;
 const elo=c==='w'?e.be:c==='b'?e.we:'';
 const tc=((e.meta||{}).tc)||tcOf(e);
 const meta=[c==='w'?L('بالأبيض','as White'):c==='b'?L('بالأسود','as Black'):'',tc,fmtDate(e.date,innerWidth<=560)].filter(Boolean).join(' · ');
 const acc=cardAcc(e)||[];
 const mine=c==='b'?acc[1]:acc[0];
 const pct=typeof mine==='number'&&isFinite(mine)&&mine>0?mine:null;
 const col=pct===null?'':pct>=75?'#30D158':pct>=65?'#FFD60A':'#FF9F0A';
 const pv=pct===null?'':Math.max(3,Math.min(100,pct)).toFixed(1);
 return `<div class="ro"><button type="button" class="rok" data-open="${esc(e.id)}">`
  +badge
  +`<span class="fx"><span class="nm el"><span class="nmt">${nm}</span>${elo?` <span class="mu n">${esc(elo)}</span>`:''}</span><span class="sm el">${esc(meta)}</span></span>`
  +`<span class="mu op el lgo">${esc(e.open||'')}</span>`
  +`<span class="acw">${pct===null?'':`<span class="bar"><i style="width:${pv}%;background:${col}"></i></span><span class="n">${pct.toFixed(1)}%</span>`}</span>`
  +`<span class="cv">${chev()}</span></button>`
  +`<button type="button" class="lpx" data-del="${esc(e.id)}" title="${L('حذف','Delete')}" aria-label="${L('حذف','Delete')}">${ic('trash-2')}</button></div>`;
}
/* The library as a grid of square cards, the way a video site shows a shelf: the picture first,
   the facts under it. The picture is the two players - your own account's avatar and the
   opponent's, which is a letter on the app's own colour when the site never gave us a picture.
   A game that came in as a bare PGN has no players to draw, so it gets a white pawn on the card
   surface rather than an empty square, which would read as a card that failed to load. */
function libCard(e){
 const c=libSide(e),res=String(e.res||'');
 const won=(res==='1-0'&&c==='w')||(res==='0-1'&&c==='b');
 const lost=(res==='1-0'&&c==='b')||(res==='0-1'&&c==='w');
 const draw=/^1\/2|^½/.test(res);
 const rs=won?['w','كسبت','Won','\u2713']:lost?['l','خسرت','Lost','\u2715']:draw?['d','تعادل','Draw','=']:['mu',res||'—',res||'—',''];
 const opp=c==='w'?e.b:c==='b'?e.w:'';
 const elo=c==='w'?e.be:c==='b'?e.we:'';
 const tc=((e.meta||{}).tc)||tcOf(e);
 const acc=cardAcc(e)||[];const mine=c==='b'?acc[1]:acc[0];
 const pct=typeof mine==='number'&&isFinite(mine)&&mine>0?mine:null;
 const col=pct===null?'#4a5a50':pct>=75?'#30D158':pct>=65?'#FFD60A':'#FF9F0A';
 const mineName=c==='b'?e.b:c==='w'?e.w:'';
 const myAcct=(SET.acct&&(SET.acct['c']||SET.acct['l']))||null;
 const myAv=(myAcct&&myAcct.profile&&myAcct.profile.avatar)||null;
 const thumb=c
  ?`<span class="lpair">${avatar(mineName,myAv,1)}<span class="lvs">${L('ضد','vs')}</span>${avatar(opp||'?',null,1)}</span>`
  :`<span class="lpawn">${pcs('wP')}</span>`;
 return `<div class="lcard"><button type="button" class="lcbtn" data-open="${esc(e.id)}">`
  +`<span class="lthumb">${thumb}<span class="lres ${rs[0]}">${rs[3]?rs[3]+' ':''}${L(rs[1],rs[2])}</span></span>`
  +`<span class="lbody">`
  +`<span class="lop">${esc(e.open||L('لعبة','Game'))}</span>`
  +`<span class="lwho"><span class="lnm">${esc(opp||((e.w||'?')+' '+(c?'':'vs')+' '+(e.b||'')))}</span>${elo?`<span class="n lelo">${esc(elo)}</span>`:''}</span>`
  +`<span class="lacc"><span class="n laccn" style="color:${col}">${pct===null?'—':pct.toFixed(1)+'%'}</span><span class="lbar"><i style="width:${pct===null?0:Math.max(3,Math.min(100,pct)).toFixed(1)}%;background:${col}"></i></span></span>`
  +`<span class="ldate">${esc([c==='w'?L('بالأبيض','as White'):c==='b'?L('بالأسود','as Black'):'',tc,fmtDate(e.date,innerWidth<=560)].filter(Boolean).join(' · '))}</span>`
  +`</span></button>`
  +`<button type="button" class="lpx" data-del="${esc(e.id)}" title="${L('حذف','Delete')}" aria-label="${L('حذف','Delete')}">${ic('trash-2')}</button></div>`;
}
function renderLib(){syncNavGame();const q=($('#lsrch').value||'').toLowerCase(),a=DB.games.filter(e=>!q||[e.w,e.b,e.open].join(' ').toLowerCase().includes(q)).sort(byNewest);
 if(q!==LIBQ){LIBQ=q;LIBWIN=60}
 syncLibCount(DB.games.length);
 drawNotice();
 const bar=$('#lsrch')&&$('#lsrch').closest('.libbar');if(bar)bar.hidden=!DB.games.length;
 const la=$('#libadd');if(la)la.innerHTML=DB.games.length?`<button class="btn sm" data-nav="home">${ic('plus')} ${L('تحليل جديد','New analysis')}</button>`:'';
 const lg=$('#lib'),qv=($('#lsrch').value||'').trim();
 // One unreadable entry must not blank the list: draw the rows that work and keep the rest.
 const shown=a.slice(0,LIBWIN),groups=new Map();let rows=0;
 for(const e of shown){let h='';try{h=libCard(e)}catch(x){ERRS.push('row: '+desc(x));continue}
  const k=libWeek(e);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h);rows++}
 const left=a.length-rows;
 if(rows){
  const now=Date.now(),thisK=libWeek({t:now}),lastK=libWeek({t:now-7*864e5});
  const keys=[...groups.keys()].sort().reverse();
  lg.innerHTML=keys.map(k=>{
   // One system for every heading: they are all weeks. The two nearest are said the way a person
   // says them, and every older one is "Week of <date>" - the list used to mix "This week" with a
   // bare date, which read as a day rather than a week.
   const label=k==='old'?L('أقدم','Earlier'):k===thisK?L('هذا الأسبوع','This week'):k===lastK?L('الأسبوع الماضي','Last week')
    :L('أسبوع '+fmtDate(k),'Week of '+fmtDate(k));
   return `<div class="wk"><div class="hd">${esc(label)}</div><div class="gr">${groups.get(k).join('')}</div></div>`}).join('')
   +(left>0?`<button class="btn sm libmore" data-libmore="1">${moreOf(Math.min(60,left),a.length)}</button>`:'');
 }else{
  lg.innerHTML=qv?emptyBox('search',L('لا توجد نتائج','No matches'),L(`لا توجد لعبة تطابق «${esc(qv)}».`,'No game matches your search.'),`<button class="btn sm" data-libclear="1">${L('امسح البحث','Clear the search')}</button>`)
   :DB.notice&&DB.writable===false?emptyBox('triangle-alert',L('تعذّرت قراءة المكتبة','The library could not be read'),L('ألعابك على الجهاز، لكن البرنامج لا يستطيع الوصول إليها. أي تحليل الآن لن يُحفظ.','Your games are on this computer, but the app cannot reach them. Anything you analyse now will not be saved.'),`<button type="button" class="btn" data-newlib="1">${L('ابدأ مكتبة جديدة واحتفظ بالمكتبة القديمة','Start a new library and keep the old one')}</button>`)
   :emptyBox('folder',L('المكتبة فارغة','The library is empty'),L('حلّل لعبة وسيُحفظ كل تحليل هنا.','Analyze a game and every analysis is kept here.'),`<button class="btn pri" data-nav="home">${ic('plus')} ${L('تحليل جديد','New analysis')}</button>`);
 }
 const lh=$('#libhint');if(lh)lh.textContent=a.length?L(CNTn(a.length,'لعبة واحدة محفوظة · اضغط عليها لفتحها','لعبتان محفوظتان · اضغط على أي منهما لفتحها','# ألعاب محفوظة · اضغط على أي منها لفتحها','# لعبة محفوظة · اضغط على أي منها لفتحها'),`${a.length} saved ${a.length===1?'game':'games'} · click any one to open it again`):'';
 const cb=lg.querySelector('[data-libclear]');if(cb)cb.addEventListener('click',()=>{$('#lsrch').value='';renderLib();$('#lsrch').focus()});
 const mb=lg.querySelector('[data-libmore]');if(mb)mb.addEventListener('click',()=>{LIBWIN+=60;renderLib()});
 const nb=lg.querySelector('[data-newlib]');if(nb)nb.addEventListener('click',()=>askNewLibrary(nb))}
/* ---------- import (desktop: via local server · self-hosted site: direct from the browser) ---------- */
const hdr=p=>{const o={};String(p).replace(/\[(\w+)\s+"([^"]*)"\]/g,(_,k,v)=>o[k]=v);return o};
const IMPERR={not_found:['اسم المستخدم غير موجود على الموقع.','Username not found on that site.'],blocked:['رفض الموقع الطلب (حظر مؤقت). حاول بعد دقيقة.','The site blocked the request. Try again in a minute.'],rate_limited:['طلبات كثيرة، انتظر دقيقة ثم حاول.','Too many requests — wait a minute and retry.'],timeout:['تأخر الموقع في الرد. حاول مرة أخرى.','The site took too long. Try again.'],bad_request:['اسم المستخدم غير صالح — الأحرف والأرقام والشرطة فقط، بلا مسافات. صحّحه في الإعدادات.','That username is not a valid handle — letters, digits, dash and underscore, no spaces. Fix it in Settings.'],
 network:['لا يوجد اتصال بالإنترنت أو الموقع غير متاح.','No internet connection, or the site is unreachable.'],upstream:['لم يردّ الموقع كما هو متوقع. حاول مرة أخرى بعد دقيقة.','The site did not answer as expected. Try again in a minute.']};
const impErrBox=c=>`<div class="cd st-card"><div class="st-in st-left st-narrow"><div class="st-rule"><div class="tl">${L('لم يكتمل الاستيراد','The import stopped short')}</div><div class="sm">${(IMPERR[c]||IMPERR.upstream)[SET.lang==='ar'?0:1]}</div><button type="button" class="bt" id="impagain">${L('إعادة المحاولة','Try again')}</button></div></div></div>`;
let IMPORTER=null,IMPST={page:0,before:0,more:false,fold:false};
function siteImporter(){if(IMPORTER)return IMPORTER;
 const UP={chesscom:'https://api.chess.com',lichess:'https://lichess.org'};
 const getText=async(url,accept)=>{const ac=new AbortController(),to=setTimeout(()=>ac.abort(),20000);
  try{const r=await fetch(url,{signal:ac.signal,headers:{Accept:accept||'application/json'},credentials:'omit',referrerPolicy:'no-referrer'});
   if(!r.ok){const e=new Error('upstream '+r.status);e.code=r.status===404?'not_found':r.status===403?'blocked':r.status===429?'rate_limited':'upstream';throw e}return r.text()}
  catch(e){if(!e.code)e.code=e.name==='AbortError'?'timeout':'network';throw e}finally{clearTimeout(to)}};
 return IMPORTER=CLIMP.mk({UP,getText,getJSON:async u=>JSON.parse(await getText(u))})}
const fetchImport=(site,user,page,before)=>api(`/api/import?site=${site}&user=${encodeURIComponent(user)}${site==='c'?(page?'&page='+page:''):(before?'&before='+before:'')}`);
const fetchAccount=(site,user)=>api(`/api/account?site=${site}&user=${encodeURIComponent(user)}`);
const analyzedFor=g=>DB.games.find(e=>(g.url&&e.meta&&e.meta.url===g.url)||(!g.url&&e.w===g.w.n&&e.b===g.b.n&&e.date===g.date&&e.res===g.res));
// The line under a player's name is the rating, said as a rating: "280 · ELO". The country
// code that used to sit there read as part of the number.
// "280 · ELO" is a value, not a sentence: it reads in the same order in both languages, the way the
// engine line above the settings card does. Left to the RTL paragraph it came out as "ELO · 280" in
// Arabic, which put the label first and the number where the eye does not look for it.
const eloLine=p=>{const bits=[];if(p&&p.rating)bits.push(`<span class="n">${esc(p.rating)}</span> · ELO`);if(p&&p.title)bits.push(esc(p.title));return bits.length?`<span dir="ltr">${bits.join(' · ')}</span>`:''};
const profileCard=p=>p?`<div class="row" style="padding:10px;background:var(--chip);border-radius:14px">${avatar(p.name,p.avatar,1)}<div><b>${esc(p.name)}</b><div class="mu">${eloLine(p)}</div></div></div>`:'';
function gameCard(g,i){const me=g.me,done=analyzedFor(g);
 const rc=!me||g.res==='1/2-1/2'||g.res==='*'?'':(g.res==='1-0')===(me==='w')?'w':'l';
 // One row per game: result, the opponent and their rating, then mode, date and opening,
 // then either the accuracy you scored or the Analyze button. Same shape as the design.
 const res=rc==='w'?`<span class="rs w">\u2713 ${L('\u0643\u0633\u0628\u062a','Won')}</span>`:rc==='l'?`<span class="rs l">\u2715 ${L('\u062e\u0633\u0631\u062a','Lost')}</span>`:`<span class="rs d">= ${L('\u062a\u0639\u0627\u062f\u0644','Draw')}</span>`;
 const opp=me==='w'?g.b:me==='b'?g.w:(g.b&&g.b.n?g.b:g.w);
 const side=me==='w'?L('\u0628\u0627\u0644\u0623\u0628\u064a\u0636','as White'):me==='b'?L('\u0628\u0627\u0644\u0623\u0633\u0648\u062f','as Black'):'';
 const acc=done?cardAcc(done):null,ap=acc?(me==='w'?acc[0]:acc[1]):null;
 const bar=ap!=null?`<span class="accwrap"><span class="bar"><i style="width:${Math.round(ap)}%;background:${ap>=75?'var(--color-accent)':ap>=60?'var(--color-caution)':'var(--color-warning)'}"></i></span><span class="n">${cardPct(ap)}</span></span>`
   :`<button type="button" class="btn" data-ig="${i}" style="height:32px">${L('\u062d\u0644\u0651\u0644','Analyze')}</button>`;
 return `<div class="ro k" data-open-card="${done?esc(done.id):''}">${res}
  <span class="fx"><span class="nm el">${nameRating((opp&&opp.n)||'?',(opp&&opp.r)||'','sm n')}</span>
   <span class="sm">${side}${g.tc?` \u00b7 <span class="n">${esc(g.tc)}</span>`:''}${g.date?` \u00b7 <span class="n">${esc(g.date)}</span>`:''}</span></span>
  <span class="sm el" style="width:min(38%,300px)">${esc(g.open||'')}</span>
  ${bar}<span class="cv"></span></div>`}
/* A big account brings back 1500 games in one go, and every card is two avatars and a row of
 facts: 341ms and 38,000 elements here, several times that on a slow machine. The list draws a
 page of them and offers the rest, the same way the library does. */
let IMPWIN=40;
function renderGames(head){
 const shown=IG.slice(0,IMPWIN),left=IG.length-shown.length;
 $('#gl').innerHTML=(head?`<p class="mu" style="margin:0 0 8px">${head}</p>`:'')
  +`<button type="button" class="hd accthd" data-impfold="1" aria-expanded="${IMPST.fold?'false':'true'}"><span>${L('ألعاب الحساب','Account games')} · <span class="n">${IG.length}</span></span>${ic('chevron-down')}</button><div class="gr"${IMPST.fold?' hidden':''}>`+shown.map(gameCard).join('')
  +(left>0?`<div class="showmore" data-impmore="1">${moreOf(Math.min(40,left),IG.length)}</div>`:'')
  +(IMPST.more?`<div class="showmore" id="imore">${ic('history')} ${L('ألعاب أقدم','Load older games')}</div>`:'')+'</div>'}
async function doImport(more){
 const u=$('#iuser').value.trim(),box=$('#gl'),pf=$('#iprof');
 if(!/^[A-Za-z0-9_-]{2,40}$/.test(u)){box.innerHTML=emptyBox('triangle-alert',L('اسم المستخدم غير صالح','Invalid username'));return}
 const page=more?IMPST.page+1:0,before=more?IMPST.before:0;
 if(!more){setImportGames([]);IMPWIN=40;pf.innerHTML='';box.innerHTML='<div class="empty"><span class="dlgsp"></span></div>'}else $('#imore')&&($('#imore').disabled=true);
 $('#igo').disabled=true;
 try{const j=await fetchImport(ISITE,u,page,before);
  setImportGames(more?IG.concat(j.games||[]):(j.games||[]));IMPST={page,before:IG.length?Math.min(...IG.map(g=>g.t||Infinity)):0,more:!!j.more,fold:IMPST.fold};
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
// A file that holds more than one game is refused, not trimmed to its first or its last: the reader
// cannot tell which game they are looking at. The message goes in the paste card's own error line
// and in the import area the file came from, so it appears wherever the reader is looking.
function refuseMultiGame(){
 const t=L('هذا الملف يحتوي على أكثر من لعبة. افتح لعبة واحدة في كل مرة.','This file holds more than one game. Open one game at a time.');
 // The message lives in the paste card, so the card is opened for it: a refusal the reader cannot
 // see is the same as no message at all.
 const card=$('#pgnc');if(card)card.hidden=false;
 const msg=$('#msg');if(msg){msg.className='err';msg.textContent=t;msg.scrollIntoView({block:'nearest'})}
 const gl=$('#gl');if(gl)gl.innerHTML='<div class="ro"><div class="fx"><div class="sm">'+esc(t)+'</div></div></div>';
}
function renderMe(){const p=SET.prof&&(SET.prof.c||SET.prof.l),el=$('#me');if(!p){el.hidden=true;return}el.hidden=false;el.innerHTML=avatar(p.name,p.avatar)+`<span>${esc(p.name)}</span>`}
/* ---------- stats ---------- */
const SITEN={c:'Chess.com',l:'Lichess'};
// The username field takes whatever is typed into it, so a display name can end up here. Asking
// the site about "Omar Bendary" earns a 400 from our own server, and the reader used to be told
// the site had failed. A handle that cannot exist is a field to fix, and it is not sent at all.
const HANDLE=/^[A-Za-z0-9_-]{2,40}$/;
async function refreshAcct(site,force){const u=SET.me[site];if(!u)return;
 if(!HANDLE.test(u)){if(VIEW==='stats')toast(L('اسم مستخدم '+SITEN[site]+' غير صالح — الأحرف والأرقام والشرطة فقط، بلا مسافات. صحّحه في الإعدادات.','That '+SITEN[site]+' username is not a valid handle — letters, digits, dash and underscore, no spaces. Fix it in Settings.'));return}
 const A=SET.acct[site];if(!force&&A&&A.u===u&&Date.now()-A.t<6e5)return;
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
function acctHead(site){
 // The account a site tab is showing: who it is, which site it is on, and the Refresh that asks
 // the site again instead of waiting for the six-minute cache to run out. Both sites draw it, so
 // a Lichess account has the same card as a Chess.com one.
 const u=SET.me[site],A=SET.acct[site];
 return `<div class="stcard stacct"><div class="row" style="gap:14px;min-width:0">${avatar((A&&A.profile&&A.profile.name)||u,(SET.prof&&SET.prof[site]&&SET.prof[site].avatar)||null,1)}<div style="min-width:0"><b>${esc((A&&A.profile&&A.profile.name)||u)}</b><div class="mu">${eloLine(A&&A.profile)||SITEN[site]}</div></div></div><button class="btn sm" data-sync="${site}">${ic('refresh-cw')} ${L('تحديث','Refresh')}</button></div>`}
// The tabs are the accounts that are set up, then the games analysed here. A site with no username
// has nothing to show, so it gets no tab; the one you are on is kept if it still has one.
const acctSites=()=>['c','l'].filter(s=>SET.me[s]);
let STTAB='c';
function renderStats(quiet){
 const el=$('#stc');if(!el)return;
 // A screen with no username used to count nothing and then print that nothing as results: 0%
 // average, "Games analysed 0", 0/0/0 results. The library records which side was yours, so the
 // figures are counted from that; and where there is genuinely nothing to count the screen says so
 // and asks for the one thing that fills it, the username, instead of showing zeros.
 const names=[SET.me.c,SET.me.l].filter(Boolean);
 const S=CLStats.statsFrom(DB.games,names,undefined,true);
 const SITES=acctSites();
 if(STTAB!=='here'&&!SITES.includes(STTAB))STTAB=SITES[0]||'here';
 const site=STTAB==='here'?null:STTAB;
 const A=(site&&SET.acct&&SET.acct[site])||null,modes=(A&&A.stats&&A.stats.modes)||null;
 const resT=(site&&A&&A.stats&&A.stats.total)?A.stats.total:{w:S.W,d:S.Dr,l:S.Lo};
 const total=resT.w+resT.d+resT.l;
 const acc=Math.round(S.avgAcc||0);
 const lastG=DB.games.slice().sort((x,y)=>String(y.date||'').localeCompare(String(x.date||'')))[0];
 // The figure under "Last game" is the accuracy you scored in it. It read the first element of
 // the pair, which is White's number whether or not you were White.
 const lastPA=lastG?CLStats.accuracyOf(lastG):null;
 const lastMine=lastG?(lastG.me==='b'||(SET.me.c&&String(lastG.b||'').toLowerCase()===String(SET.me.c).toLowerCase())||(SET.me.l&&String(lastG.b||'').toLowerCase()===String(SET.me.l).toLowerCase()))?'b':'w':'w';
 const lastAcc=lastPA?Math.round(lastPA[lastMine==='b'?1:0]||0):0;
 const delta=S.n>1?Math.round((lastAcc-(S.avgAcc||0))*10)/10:0;
 const importBtn=`<button type="button" class="btn pri" data-nav="home">${ic('plus')} ${L('حلّل لعبة','Analyse a game')}</button>`;
 // One shape for every empty card: what is missing, one line of why, and the action that fills it.
 const emptyCard=(h,line,act)=>`<div class="stcard"><h4>${h}</h4><div class="stempty"><p class="stquiet">${line}</p>${act||''}</div></div>`;
 const ring=`<svg class="sting" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="trk"/><circle cx="60" cy="60" r="52" class="val" stroke-dasharray="${(acc*3.267).toFixed(1)} 327"/></svg>`;
 const hero=(S.n||total)?`<div class="stcard sthero"><div class="stheroa">${ring}<div class="stheroacc"><b>${acc}%</b><span>${L('متوسط الدقة','Avg accuracy')}</span></div></div>
  <div class="stherob"><div class="stlast"><span>${L('آخر لعبة','Last game')} <b>${lastAcc}%</b></span>${S.n>1?`<em class="stchip ${delta<0?'neg':'pos'}">${delta>=0?'↑':'↓'} ${Math.abs(delta).toFixed(1)} ${delta>=0?L('فوق متوسطك','above your average'):L('تحت متوسطك','below your average')}</em>`:''}</div>
  ${modes&&['rapid','blitz','bullet'].some(k=>modes[k])?`<div class="stmodes">${['rapid','blitz','bullet'].map(k=>{const m=modes&&modes[k];return m?`<div><span>${modeL(k)}</span><b>${esc(m.rating||'—')}</b></div>`:''}).join('')}</div>`
   :`<div class="stmodes stsrc"><div><span>${L('المصدر','Source')}</span><b>${site?L('حساب '+SITEN[site],SITEN[site]+' account'):L('ألعابك هنا','My games here')}</b></div><div><span>${L('ألعاب محللة','Games analysed')}</span><b>${S.n}</b></div></div>`}</div></div>`
  :`<div class="stcard sthero stheroempty"><div><div class="tl">${L('لا توجد أرقام بعد','No figures yet')}</div><p class="stquiet">${L('حلّل لعبة واحدة على الأقل، وستجد هنا متوسط دقتك ونتائجك وافتتاحياتك.','Analyse at least one game and your average accuracy, results and openings appear here.')}</p>${importBtn}</div></div>`;
 const rt=total||1;
 const results=total?`<div class="stcard"><h4>${L('النتائج','Results')}<span class="sttot"><b class="n">${total}</b> ${L('لعبة','games')}</span></h4><div class="stbar"><i class="w" style="width:${resT.w/rt*100}%"></i><i class="d" style="width:${resT.d/rt*100}%"></i><i class="l" style="width:${resT.l/rt*100}%"></i></div>
  <div class="stnums"><div><b class="w">${Math.round(resT.w/rt*100)}%</b><span>${L('فوز','Wins')} <i class="n">${resT.w}</i></span></div><div><b class="d">${Math.round(resT.d/rt*100)}%</b><span>${L('تعادل','Draws')} <i class="n">${resT.d}</i></span></div><div><b class="l">${Math.round(resT.l/rt*100)}%</b><span>${L('خسارة','Losses')} <i class="n">${resT.l}</i></span></div></div></div>`
  :emptyCard(L('النتائج','Results'),L('لم تُحفظ نتيجة بعد، فلا شيء لتقسيمه.','No result has been saved yet, so there is nothing to divide.'),importBtn);
 // One list feeds both the bars and the dates. They used to come from two places - the trend from
 // the stats and the dates from every game - so a game without an accuracy shifted every label
 // one column left of its own bar, and the card drew one bar over five empty tracks.
 const mineOf=g=>{const pa=cardAcc(g);if(!pa)return null;
  const b=(g.me==='b'||(SET.me.c&&String(g.b||'').toLowerCase()===String(SET.me.c).toLowerCase())||(SET.me.l&&String(g.b||'').toLowerCase()===String(SET.me.l).toLowerCase()));
  return Math.round(pa[b?1:0]||0)};
 const trendG=DB.games.slice().sort((x,y)=>String(x.date||'').localeCompare(String(y.date||''))).slice(-7);
 const tr=trendG.map(mineOf),dates=trendG.map(g=>String(g.date||'').slice(5));
 const trN=tr.filter(v=>v!=null).length;
 const accCard=trN<2?emptyCard(L('الدقة في آخر 7 ألعاب','Accuracy, last 7 games'),L('يظهر الاتجاه من لعبتين محللتين فأكثر.','The trend needs two analysed games or more.'),importBtn)
  :`<div class="stcard"><h4>${L('الدقة في آخر 7 ألعاب','Accuracy, last 7 games')}</h4><div class="stcols">${tr.map((v,i)=>`<div class="stcol${i===tr.length-1?' last':''}"><span class="pv">${v==null?'\u2014':Math.round(v)+'%'}</span><span class="trk"><i style="height:${v==null?0:Math.max(2,Math.round(v))}%"></i></span><span class="dt">${esc(dates[i]||'')}</span></div>`).join('')}</div></div>`;
 const ph=S.phaseTotal>1?S.phase.map((v,i)=>({v,p:Math.round(v/S.phaseTotal*100),n:[L('الافتتاح','Opening'),L('الوسط','Middlegame'),L('النهاية','Endgame')][i]})):[];
 const mis=`<div class="stcard"><h4>${L('الأخطاء حسب المرحلة','Mistakes by phase')}</h4>${ph.length?ph.map(x=>`<div class="stph"><span>${x.n}</span><i><b style="width:${x.p}%"></b></i><em>${x.p}%</em></div>`).join(''):`<div class="stempty"><p class="stquiet">${L('لا توجد أخطاء مسجّلة بعد. تظهر هنا مع أول تحليل.','No mistakes recorded yet. They appear with the first analysis.')}</p>${importBtn}</div>`}</div>`;
 const ops=Object.entries(S.openings||{}).filter(([k,v])=>k&&v.n).sort((a,b)=>b[1].n-a[1].n).slice(0,5);
 const open=ops.length?`<div class="stcard"><h4>${L('الافتتاحيات · نسبة الفوز','Openings · win rate')}</h4>${ops.map(([k,v])=>`<div class="stopen"><span>${esc(k)}</span><em>${GAMES(v.n)}</em><b>${Math.round(v.s/v.n*100)}%</b></div>`).join('')}</div>`
  :emptyCard(L('الافتتاحيات · نسبة الفوز','Openings · win rate'),L('تُقرأ الافتتاحية من اللعبة نفسها، فحلّل لعبة لتظهر هنا.','The opening is read from the game itself, so analyse one and it appears here.'),importBtn);
 const tabs=`<div class="sttabs" role="tablist">${SITES.map(s=>`<button type="button" data-sttab="${s}" class="${STTAB===s?'on':''}" role="tab" aria-selected="${STTAB===s?'true':'false'}">${L('حسابي على '+SITEN[s],'My '+SITEN[s]+' account')}</button>`).join('')}<button type="button" data-sttab="here" class="${STTAB==='here'?'on':''}" role="tab" aria-selected="${STTAB==='here'?'true':'false'}">${L('ألعابي هنا','My games here')}</button></div>`;
 // No username on either site: the figures above are then counted from the side each saved game
 // records, and this card is the one thing on the screen that asks for the username itself.
 const ask=names.length?'':`<div class="stcard stask"><div class="tl">${L('أضف اسمك على الموقع','Add your username')}</div><p class="stquiet">${L('نتائجك وافتتاحياتك تُحسب باسمك على Chess.com أو Lichess. اكتب الاسم مرة واحدة.','Your results and openings are counted against your name on Chess.com or Lichess. Type it once.')}</p>
  <div class="staskrow"><span class="sg" id="stsite" role="tablist"><b data-stsite="c" class="s" role="tab">Chess.com</b><b data-stsite="l" role="tab">Lichess</b></span><input class="in fx" id="stuser" placeholder="${L('اسم المستخدم','username')}" autocomplete="off" spellcheck="false" maxlength="40"><button type="button" class="btn pri" data-stuser="1">${L('احفظ','Save')}</button></div></div>`;
 el.innerHTML=`<div class="pghead"><h1 class="pgt">${L('إحصائيات','Statistics')}</h1><p class="pgsub">${L(D.st_sub[0],D.st_sub[1])}</p></div>${tabs}${ask}
  ${site?acctHead(site):''}${hero}<div class="strow"><div class="stcolwrap">${accCard}${mis}</div><div class="stcolwrap">${results}${open}</div></div>`;
 if(!quiet&&site&&!modes)refreshAcct(site);
}
// The tab click called a setter that was never written. Every click on a tab threw a
// ReferenceError before the screen re-rendered, so the pill never moved and the screen never
// changed: the tabs looked dead. The setter lives next to the state it owns now.
function STsetTabValue(v){const S=acctSites();STTAB=(v==='here'||S.includes(v))?v:(S[0]||'here')}
document.addEventListener('click',e=>{const b=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('[data-sttab]');if(!b)return;STsetTabValue(b.dataset.sttab);renderStats(true);
 // Switching to an account tab asks that site, the same as opening the screen on it does: the tab
 // is the whole way to a Lichess account's numbers, so it must not sit on an empty card.
 if(b.dataset.sttab!=='here')refreshAcct(b.dataset.sttab)});
// The username the statistics screen asks for when none is set. Saving it is the same write the
// home screen makes, so the account tab and the figures appear from one place.
let STASK_SITE='c';
function saveStUser(){const i=$('#stuser');if(!i)return;const u=String(i.value||'').trim();if(!u){i.focus();return}
 SET.me[STASK_SITE]=u.toLowerCase();store.set();renderMe();renderStats(true);refreshAcct(STASK_SITE,true);
 toast(L('حُفظ الاسم','Username saved'))}
document.addEventListener('click',e=>{
 const s=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('[data-stsite]');
 if(s){STASK_SITE=s.dataset.stsite;$$('#stsite b').forEach(b2=>b2.classList.toggle('s',b2===s));const i=$('#stuser');if(i){i.placeholder=L(STASK_SITE==='c'?'اسم المستخدم على Chess.com':'اسم المستخدم على Lichess',STASK_SITE==='c'?'Your Chess.com username':'Your Lichess username');i.focus()}return}
 const b=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('[data-stuser]');
 if(b)saveStUser()});
document.addEventListener('keydown',e=>{if(e.key!=='Enter')return;if(/** @type {HTMLElement} */ (e.target).id==='stuser'){e.preventDefault();saveStUser()}});
/* ---------- settings ---------- */
function renderSet(){
 /* Settings, built from the design's groups: General, Board & sound, Engine, My accounts on the
    left; Data and About on the right. Every control here reads or writes the same SET keys the
    old screen did, so nothing about saving changed - only the shape of the screen. */
 const D2=depths(),DN=[L('سريع','Fast'),L('متوازن','Balanced'),L('قوي','Strong'),L('أقصى','Max')];
 const di=Math.max(0,Math.min(SET.di|0,D2.length-1));
 const n=DB.games.length;
 // Every file is sealed with AES-256-GCM whether or not the machine has a credential store; what
 // the store changes is whether the 32-byte key is protected by the OS or sits in a file. Saying
 // "unencrypted" here was not true, and a security claim in the UI has to be literally true.
 const libLine=SECURE?L('محفوظة على جهازك ومشفّرة، ومفتاحها محفوظ في خزنة مفاتيح النظام.','On your device, encrypted, with its key held by the system credential store.')
  :L('محفوظة على جهازك ومشفّرة، لكن مفتاحها ملف على هذا الجهاز غير محمي بخزنة مفاتيح النظام.','On your device, encrypted; its key is a file on this machine, not protected by the system credential store.');
 // Board colours are the app's own four themes; the swatch shape is the design's 28px chip.
 const SW=[['green','#ebecd0','#739552'],['brown','#f0d9b5','#b58863'],['blue','#dee3e6','#8ca2ad'],['slate','#cfd3d8','#5b6573']];
 const SWN={green:L('أخضر','Green'),brown:L('بني','Brown'),blue:L('أزرق','Blue'),slate:L('رمادي','Slate')};
 const swatch=([k,a2,b2])=>`<button type="button" class="bsw${String(SET.board)===k?' on':''}" data-set="board:${k}" aria-label="${SWN[k]}" title="${SWN[k]}" style="background:conic-gradient(${a2} 25%,${b2} 0 50%,${a2} 0 75%,${b2} 0)"></button>`;
 // A segmented control is a radio group, so it says so: the container is the group, each option is a
 // radio, and only the selected one sits in the tab order (arrows move between them).
 const seg=(k,items)=>`<div class="sg" style="direction:${k==='lang'&&SET.lang==='ar'?'rtl':'ltr'}" role="radiogroup">${items.map(([v,t])=>{const on=String(SET[k])===v;return `<b data-set="${k}:${v}" role="radio" aria-checked="${on?'true':'false'}" tabindex="${on?'0':'-1'}" class="${on?'s':''}">${t}</b>`}).join('')}</div>`;
 const kb=[['\u2190 / \u2192',L('الحركة السابقة / التالية','Previous / next move')],['Home / End',L('أول حركة / آخر حركة','First / last move')],['F',L('اقلب الرقعة','Flip the board')],['Ctrl+O',L('افتح ملف PGN','Open a PGN file')],['Ctrl+V',L('الصق PGN','Paste a PGN')],['Ctrl+F',L('بحث المكتبة','Search the library')],['Esc',L('إلغاء التحليل','Cancel the analysis')]];
 // The design's own structure: a heading, then a two-column grid of groups, each group a .hd
 // label over one .gr card of .ro rows. Nothing here is a new component.
 const grp=(h,inner)=>`<div><div class="hd">${h}</div><div class="gr">${inner}</div></div>`;
 const row=(inner,cls)=>`<div class="ro${cls?' '+cls:''}">${inner}</div>`;
 $('#setc').innerHTML=`
 <div><h1 class="lt">${L('الإعدادات','Settings')}</h1></div>
 <div class="setgrid2">
  <div class="setcol2">

   ${grp(L('عام','General'),row(`<span class="fx">${L('اللغة','Language')}</span>${seg('lang',[['ar','العربية'],['en','English']])}`))}

   ${grp(L('الرقعة والصوت','Board &amp; sound'),
     row(`<span class="fx">${L('ألوان الرقعة','Board colors')}</span><span class="ctl"><span class="bsws">${SW.map(swatch).join('')}</span></span>`,'t2')+
     row(`<span class="fx">${L('أصوات الحركات','Move sounds')}</span><span class="ctl"><button type="button" class="sw${SET.snd?' on':''}" role="switch" aria-checked="${SET.snd?'true':'false'}" aria-label="${L('أصوات الحركات','Move sounds')}" data-set="snd:${SET.snd?0:1}"></button></span>`)+
     row(`<span class="fx">${L('مستوى الصوت','Volume')}</span><span class="ctl"><input class="vol" type="range" min="0" max="1" step=".05" value="${SET.vol}" style="--volp:${Math.round(SET.vol*100)}%" id="vol" aria-label="${L('مستوى الصوت','Volume')}"><span class="mu n volpct" id="volpct">${Math.round(SET.vol*100)}%</span></span>`))}

   ${grp(L('المحرك','Engine'),
     // A row with a chevron and a value is a control, so it is one: a real button, in the tab
     // order, that opens the same depth dialog the Game screen's dropdown drives.
     `<button type="button" class="ro k" data-set="depthdlg:1" aria-haspopup="dialog" aria-label="${L('عمق التحليل','Analysis depth')} · ${DN[di]} ${D2[di]}"><span class="fx">${L('عمق التحليل','Analysis depth')}</span><span class="mu">${DN[di]} · <span class="n">${D2[di]}</span></span><span class="cv">${chev()}</span></button>`+
     (ENGT&&!/جارٍ|starting/i.test(ENGT)
       ?row(`<span class="fx">${L('المحرك','Engine')}</span><span class="mu n">${esc(ENGT)}</span>`,'t2')
       :row(`<span class="fx"><span class="st-dot"></span>${L('جارٍ تشغيل المحرك…','The engine is starting…')}</span><span class="mu">${L('جارٍ التشغيل','Starting')}</span>`,'t2'))+
     // The Light switch says what it costs, not only what it saves: one thread and 128MB is the
     // smallest footprint the app can analyse in, and the slowest analysis it can do.
     row(`<div class="fx"><div>${L('وضع توفير الذاكرة','Low memory mode')}</div><div class="sm">${L('خيط واحد و128 ميجابايت: أقل ذاكرة، وأبطأ تحليل. يطبَّق من التحليل التالي.','One thread and 128 MB: the smallest memory use, and the slowest analysis. Applies from the next analysis.')}</div></div><span class="ctl"><button type="button" class="sw${SET.light?' on':''}" role="switch" aria-checked="${SET.light?'true':'false'}" aria-label="${L('وضع توفير الذاكرة','Low memory mode')}" data-set="light:${SET.light?0:1}"></button></span>`,'t2'))}

   ${grp(L('حساباتي','My accounts'),
     row(`<div class="fx"><div>${L('اسمك على المواقع','Your usernames')}</div><div class="sm">${L('يستخدمهما التطبيق ليتعرّف على ألعابك ويبني إحصائياتك.','Used to find your side in games and build your statistics.')}</div>
      <div class="acct2"><label>Chess.com<input class="in" id="sme-c" placeholder="${L('اسم المستخدم','username')}" value="${esc(SET.me.c)}" maxlength="40"></label><label>Lichess<input class="in" id="sme-l" placeholder="${L('اسم المستخدم','username')}" value="${esc(SET.me.l)}" maxlength="40"></label></div></div>`,'t2'))}

  </div>
  <div class="setcol2">

   ${grp(L('بياناتك','Data'),
     // What this row says is what a reader needs before pressing the red button: how much is there
     // and where it lives. The key store and the cipher belong in About, not beside a delete.
     row(`<div class="fx"><div>${L('المكتبة','Library')}</div><div class="sm"><span class="n" dir="ltr">${n}</span> <span class="smline" dir="${SET.lang==='ar'?'rtl':'ltr'}">${L(CNTn(n,'لعبة واحدة مع تحليلها','لعبتان مع تحليلهما','ألعاب مع تحليلها','لعبة مع تحليلها'),'game'+(n===1?'':'s')+' with analysis')} · ${L('محفوظة على جهازك، ومشفّرة.','On this device, encrypted.')}</span></div></div>`,'t2')+
     row(`<button type="button" class="bt fx" data-set="export:1">${L('نسخة احتياطية','Back up')}</button><button type="button" class="bt fx" data-set="restore:1">${L('استعادة','Restore')}</button><input type="file" id="rfile" accept=".json,application/json" hidden>`)+
     row(`<div class="fx"><div>${L('حذف كل الألعاب','Delete all games')}</div><div class="sm">${L('يحذف كل لعبة وكل تحليل على هذا الجهاز. لا يمكن التراجع.','Removes every game and analysis on this device. This cannot be undone.')}</div></div><button type="button" class="bt danger" data-set="wipe:1">${L('احذف الكل','Delete all')}</button>`))}

   ${grp(L('عن التطبيق','About'),
     row(`<span class="fx">${L('الإصدار','Version')}</span><span class="mu n">${VERSION}</span>`)+
     `<details class="ro disc"><summary>${L('التراخيص ومكوّنات الطرف الثالث','Licenses &amp; third-party components')}</summary>
       <div class="disc-body">Stockfish (GPLv3) · chess.js (BSD) · Staunty pieces by sadsnake1 (CC BY-NC-SA 4.0) · Lichess openings (CC0) · Lucide icons (ISC) · Inter &amp; Vazirmatn (OFL)<br>${L('غير تابع لـ Chess.com أو Lichess.','Not affiliated with Chess.com or Lichess.')}</div></details>
      ${/* The shortcuts used to live behind a disclosure, so the only way to read the documented
           keys was to open one - and the two that mattered most were the two listed first. The list
           is part of the card now and reads without a click. */''}
      <div class="ro kbhead"><span class="fx">${L('اختصارات لوحة المفاتيح','Keyboard shortcuts')}</span></div>
      <div class="ro kbrow"><div class="disc-body">${kb.map(([k,d])=>`<div class="kb"><kbd>${k}</kbd><span>${d}</span></div>`).join('')}<div class="kb"><span class="sm">${L('على ماك استخدم Cmd بدلًا من Ctrl.','On macOS use Cmd instead of Ctrl.')}</span></div></div></div>`+
     row(`<span class="sm">${L('ChessLens يعمل على جهازك. ألعابك وتحليلاتك لا تُرسل إلى أي مكان.','ChessLens runs on your device. Your games and analysis are not sent anywhere.')}</span>`,'t2')+
     row(`<span class="sm">${libLine}</span>`,'t2')+
     `<div class="ro t2" id="aboutgrp"></div>`)}

  </div>
 </div>`;
 const rf=$('#rfile');if(rf)rf.addEventListener('change',restoreBackup);
 // renderSet rewrites the whole card, so the About block (and the signature inside it) has to
 // be put back every time or it disappears after any settings change.
 renderSetAbout();fitPage()}
/* restore a backup made with the Backup button: keep every game that has an id, a PGN and evaluations */
async function restoreBackup(e){const f=e.target.files[0];e.target.value='';
 if(!f||f.size>1.5e8){toast(L('الملف كبير جدًا','That file is too large'));return}
 let arr;try{arr=JSON.parse(await f.text())}catch(x){toast(L('الملف ليس نسخة احتياطية صالحة','Not a valid ChessLens backup'));return}
 if(!Array.isArray(arr)){toast(L('الملف ليس نسخة احتياطية صالحة','Not a valid ChessLens backup'));return}
 const {good}=goodGames(arr);
 if(!good.length){toast(L('لا توجد ألعاب صالحة في الملف','No valid games in that file'));return}
 dlgRestore(f.name,good.length,()=>applyRestore(good,arr.length))}
/* The write half, run from the restore dialog once the file and its contents have been shown. */
async function applyRestore(good,total){
 const {saved:n,failed,ids:want}=await restoreGames(good,store);
 renderRecent();if(VIEW==='set')renderSet();if(VIEW==='lib')renderLib();
 // Report what is actually in the library, not how many writes returned 200: the two were
 // different numbers, and the message said the bigger one.
 const kept=DB.games.filter(g=>want.has(g.id)).length;
 const bad=failed+(n-kept);
 if(!n)toast(L('لا توجد ألعاب صالحة في الملف','No valid games in that file'));
 else if(bad)toast(L(`تم استرجاع ${GAMES(kept)} من ${GAMES(total)}، وتعذّر استرجاع ${GAMES(bad)}.`,'Restored '+kept+' of '+total+', skipped '+bad));
 else toast(L(`تم استرجاع ${GAMES(kept)}.`,'Restored '+kept+' game'+(kept===1?'':'s')))}
async function exportBackup(){
 let blob,skipped=0,n=0;
 try{const ex=await store.exportFile();blob=ex.blob;skipped=ex.skipped;n=ex.n}catch(e){toast(L('تعذّر تجهيز النسخة الاحتياطية','Could not build the backup'));return}
 const url=URL.createObjectURL(blob);
 try{const a=document.createElement('a');a.href=url;a.download='chesslens-backup.json';a.click();
  // A backup that quietly leaves games out is worse than one that says so.
  toast(L(`تحتوي النسخة الاحتياطية على ${CNTn(n,'لعبة واحدة مع تحليلها','لعبتين مع تحليلهما','# ألعاب مع تحليلها','# لعبة مع تحليلها')}.`+(skipped?` تعذّر قراءة ${CNTn(skipped,'لعبة واحدة','لعبتين','# ألعاب','# لعبة')} فلم تُضَف.`:''),
    'Backup has '+n+' game'+(n===1?'':'s')+' with '+(n===1?'its':'their')+' analysis.'+(skipped?' '+skipped+' could not be read and are not in it.':'')))}
 catch(x){toast(L('تعذّر إنشاء الملف','Could not create the file'))}
 // The blob is the whole library, so the link is released once the download has taken it: it used
 // to be kept for the rest of the session, which pinned all of it in memory for nothing.
 setTimeout(()=>URL.revokeObjectURL(url),60000)}
/* ---------- board editor ---------- */
const BV={mode:'edit',grid:fenGrid(START),turn:'w',ep:'-',pal:null,palC:'b',flip:false,sel:null,err:'',hist:[],fut:[]};
const EB=new Explorer({bd:'#bd2',wrap:'#bw2',lines:'#ln2',noAct:true,flip:()=>BV.flip,btns:x=>`<button class="btn sm" data-b="edit">${ic('eraser')} ${L('تعديل الوضع','Edit position')}</button>`});
const SIGN_EL=$('#sign');   // keep a reference: rewriting the settings card detaches it
function renderSetAbout(){
 const host=$('#aboutgrp')||$('#setc');if(!host)return;
 const sign=$('#sign')||SIGN_EL;if(!sign)return;
 if(!$('#about')){const d=document.createElement('div');d.className='it about';d.id='about';
  d.innerHTML=`<div id="aboutsign"></div>`;
  host.appendChild(d)}
 const slot=$('#aboutsign');if(slot&&!slot.contains(sign)){sign.hidden=false;slot.appendChild(sign)}
}
/* An edit is a step like a move is: the dock can walk it back and forward. */
function bdSnap(){BV.fut=[];BV.hist.push({g:Object.assign({},BV.grid),t:BV.turn,e:BV.ep});if(BV.hist.length>200)BV.hist.shift()}
function bdUndo(isUndo){
 const st=isUndo?BV.hist.pop():BV.fut.pop();if(!st)return;
 (isUndo?BV.fut:BV.hist).push({g:Object.assign({},BV.grid),t:BV.turn,e:BV.ep});
 BV.grid=Object.assign({},st.g);BV.turn=st.t;BV.ep=st.e;BV.sel=null;BV.err='';BV.pal=BV.pal;renderBoard()}
// The 8 palette keys are the only way to put a piece on the board or empty a square. They sit
// in the design's own rows: one above the board, one below it, eight keys of 48px each.
// noEnds draws the piece keys only: the Select and Clear keys belong to the palette, and drawing
// them twice (once above the board and once below) made the palette look like two palettes.
/* One palette, not two. It was drawn twice - black above the board, white below it - which read as
   the same row of buttons repeated, and the second row sat under the dock on a phone. The colour is
   part of the palette now: Select, the colour switch, the six pieces of that colour, Clear. */
function palRow(){const c=BV.palC==='w'?'w':'b';
 return `<button type="button" class="pl t pl-lab${BV.pal===''?' on':''}" data-pal="" title="${L('تحديد','Select')}" aria-label="${L('تحديد','Select')}"><span class="pl-cap">${L('تحديد','Select')}</span></button>`
 +`<span class="pal-sw" role="group" aria-label="${L('لون القطعة','Piece colour')}">${[['b',L('أسود','Black')],['w',L('أبيض','White')]].map(([v,t])=>`<button type="button" class="pl t pal-c${BV.palC===v?' on':''}" data-palc="${v}" aria-pressed="${BV.palC===v}" title="${t}" aria-label="${t}">${v==='b'?'\u25CF':'\u25CB'}</button>`).join('')}</span>`
 +['K','Q','R','B','N','P'].map(p=>`<button type="button" class="pl${c==='w'?' w':''}${BV.pal===c+p?' on':''}" data-pal="${c+p}" title="${L(c==='w'?'قطعة بيضاء':'قطعة سوداء',c==='w'?'White piece':'Black piece')}">${pcs(c+p)}</button>`).join('')
 +`<button type="button" class="pl t pl-lab${BV.pal==='x'?' on':''}" data-pal="x" title="${L('إفراغ المربع','Empty the square')}" aria-label="${L('إفراغ المربع','Empty the square')}"><span class="pl-cap">${L('إفراغ','Clear')}</span></button>`}
function renderBoard(){
 const el=$('#bpanel'),ed=BV.mode==='edit',narrow=innerWidth<=860;
 $('#v-board .edgrid').classList.toggle('play',!ed);
 const canU=ed?BV.hist.length>0:EB.hist.length>0,canR=ed?BV.fut.length>0:EB.fut.length>0;
 const edHint=ed?L('اسحب قطعة إلى الرقعة، أو انقر عليها ثم على المربع.','Drag a piece onto the board, or click it then click a square.')
  :L('اضغط على قطعة ثم على المربع الذي تريد نقلها إليه. يقيّم المحرك كل وضع ويعرض لك الخطوط الأفضل.','Click a piece, then a square. The engine evaluates every position and shows the best lines.');
 const tools=`<button type="button" class="bt ib" data-b="undo" title="${L('تراجع','Undo')}" aria-label="${L('تراجع','Undo')}"${canU?'':' disabled'}>${ic('undo-2')}</button><button type="button" class="bt ib" data-b="redo" title="${L('إعادة','Redo')}" aria-label="${L('إعادة','Redo')}"${canR?'':' disabled'}><svg class="i rdx"><use href="#i-undo-2"/></svg></button>`;
 const turnRow=`<div class="gr"><div class="ro"><span class="fx">${L('الدور على','Turn')}</span><div class="sg"><button type="button" data-turn="w"${BV.turn==='w'?' class="s"':''}>${L('الأبيض','White')}</button><button type="button" data-turn="b"${BV.turn==='b'?' class="s"':''}>${L('الأسود','Black')}</button></div></div></div>`;
 // Three buttons, not three rows of text: as .ro rows they read as labels for something else.
 const edRows=`<div class="edacts"><button type="button" class="bt" data-b="start">${ic('rotate-ccw')} ${L('الوضع الابتدائي','Starting position')}</button><button type="button" class="bt" data-b="empty">${ic('grid-2x2')} ${L('رقعة فارغة','Empty board')}</button><button type="button" class="bt" data-b="flip">${ic('arrow-up-down')} ${L('اقلب الرقعة','Flip board')}</button><div class="edtrow"><div class="edtools">${tools}</div></div></div>`;
 const fenRow=`<div class="fenblk"><div class="cd"><div class="hd fenlab">FEN</div><textarea class="in edfen" id="fen" dir="ltr" spellcheck="false" aria-label="FEN"${ed?'':' readonly'}>${esc(ed?gridFen(BV.grid,BV.turn,BV.ep):EB.fen)}</textarea><div class="edbtns"><button type="button" class="bt fx" data-b="cfen">${L('نسخ','Copy')}</button><button type="button" class="bt fx" data-b="fen"${ed?'':' disabled'}>${L('حمّل FEN','Load FEN')}</button></div></div></div>`;
 // The analysis is what this screen is for, so it is the primary action; playing against the
 // engine is the same view with the engine answering your moves, and it sits beside it.
 const foot=ed
  ? `<div class="edfoot"><button type="button" class="bt pb edgo" data-b="an">${ic('chart-column')} ${L('حلّل هذا الوضع','Analyse this position')}</button>`+
    `<button type="button" class="bt edgo" data-b="go">${ic('swords')} ${L('العب ضد المحرك','Play against the engine')}</button></div>`
  : `<div class="edfoot"><button type="button" class="bt pb edgo" data-b="edit">${ic('pencil')} ${L('تعديل الوضع','Edit position')}</button></div>`;
 el.innerHTML=(ed?turnRow:'')+edRows+fenRow+foot+`<p class="sm edhint">${edHint}</p>`+(BV.err?`<p class="err">${esc(BV.err)}</p>`:'');
 const bp=$('#bpal'),bp2=$('#bpal2');
 if(bp){bp.hidden=!ed;bp.innerHTML=ed?palRow():''}
 if(bp2){bp2.hidden=true;bp2.innerHTML=''}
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
/* "Analyse this position" and "Play against the engine" are the same board with the engine on it;
   what differs is what the panel says the reader is doing. The analysis is the default because it
   is what the screen is for. */
function bdAnalyse(){const fen=gridFen(BV.grid,BV.turn,BV.ep),e=gridErr(BV.grid,BV.turn);
 if(e||!new Chess().validate_fen(fen).valid){BV.err=e||L('الوضع غير صالح.','Invalid position.');renderBoard();return}
 BV.err='';BV.mode='play';EB.on=true;EB.note=L('يحلّل المحرك هذا الوضع ويعرض أفضل الخطوط. العب نقلة لترى ما بعدها.','The engine evaluates this position and shows the best lines. Play a move to see what follows.');EB.start(fen);renderBoard()}
function bdGo(){const fen=gridFen(BV.grid,BV.turn,BV.ep),e=gridErr(BV.grid,BV.turn);
 if(e||!new Chess().validate_fen(fen).valid){BV.err=e||L('الوضع غير صالح.','Invalid position.');renderBoard();return}
 BV.err='';BV.mode='play';EB.on=true;EB.note=L('العب ضد المحرك من هذا الوضع.','Play against the engine from this position.');EB.start(fen);renderBoard()}
/* ---------- router ---------- */
// The screens, in one table. Each entry says what shell the screen wears while it is on, and what
// it draws. A screen with nothing to draw (the game view draws itself when a game is opened) has no
// render, and the table is the only place that knows any of this: before, the shell classes were a
// chain of toggles in route() and the drawing was a second chain of ifs, so the two halves of one
// screen's definition sat apart and could drift.
const SCREENS = {
  home:  {shell:'page-scroll', render(){syncHomeState();renderImportHint()}},
  lib:   {shell:'page-scroll', render:renderLib},
  game:  {shell:'game-open page-scroll'},
  stats: {shell:'page-scroll', render(){renderStats()}},
  set:   {shell:'page-scroll', render(){renderSet();renderSetAbout()}},
  board: {shell:'page-scroll bd-open', render(){renderBoard();try{fitPage()}catch(e){}}},
};
const SHELL_CLASSES = ['game-open', 'bd-open', 'page-scroll'];

// The one entry point. It reads the current view from the store, puts the shell in the state that
// view needs, and asks the view to draw itself. Redrawing the screen you are already on is this
// function and nothing else: no screen toggles its own visibility or the body classes.
function render(){
  const v = VIEW, screen = SCREENS[v];
  if (!screen) return;
  const shell = screen.shell ? screen.shell.split(' ') : [];
  SHELL_CLASSES.forEach(c => document.body.classList.toggle(c, shell.includes(c)));
  $$('main > section').forEach(sec => { sec.hidden = sec.id !== 'v-' + v });
  $$('#appnav [data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === v));
  if (screen.render) screen.render();
}

// Moving to a screen is more than drawing it: the arriving view fades in once, the page scrolls to
// the top, and only then does it draw. Those belong to the move, not to a redraw, which is why they
// are here and not in render().
let ROUTETOK=0;
function route(v){
  setView(v);
  // The gear leads to Settings, so it is not drawn on Settings: a control that does nothing there.
  const gear=document.querySelector(".tbgear");
  if(gear)gear.classList.toggle("gone",v==="set");
  const sec = $('#v-' + v);
  if (sec){
    // One entry animation, and only one. The class is dropped and re-added on the next frame so the
    // same view can fade in again; the old version also reset the inline animation property between
    // two forced reflows, which started a second copy of the animation, and when the class came off
    // the base .view rule played a third. Every switch moved twice, over about 420ms instead of
    // 160ms, and the two forced layouts ran inside the click.
    const tok = ++ROUTETOK;
    sec.classList.remove('enter');
    requestAnimationFrame(() => {
      if (tok !== ROUTETOK) return;
      sec.classList.add('enter');
      sec.addEventListener('animationend', () => sec.classList.remove('enter'), { once: true });
    });
  }
  scrollTo(0, 0);
  render();
}
const curFen=()=>vr?vr.fens[vr.k]:P.fens[cur];
function startExplore(){EX.note=L('جرّب حركاتك — يقيّم المحرك كل وضع.','Try your own moves — the engine evaluates each position.');setRetry(null);EX.start(curFen());setTab(TAB)}
/* ---------- events ---------- */
document.addEventListener('click',e=>{
 if(/** @type {HTMLElement} */ (e.target).closest('.bd'))return;
 // The library card's overflow menu: one tap opens it, a tap anywhere else closes it, and the
 // delete inside it is the only thing in it. Only one card's menu is open at a time.
 {const ob=/** @type {HTMLElement} */ (e.target).closest('#v-lib [data-ov]'),shut=()=>{$$('#v-lib .ovm').forEach(m=>{m.hidden=true});$$('#v-lib [data-ov]').forEach(b2=>b2.setAttribute('aria-expanded','false'))};
  if(ob){const m=ob.parentNode.querySelector('.ovm'),was=m&&!m.hidden;shut();if(m&&!was){m.hidden=false;ob.setAttribute('aria-expanded','true')}return}
  if(!/** @type {HTMLElement} */ (e.target).closest('#v-lib .ovm'))shut()}
 // The verdict table is the filter: a row filters by that verdict, and the count on either side
 // filters to that player's verdicts. The handler still looked for the shape the old table emitted
 // (.cls .cr[data-cls]) long after the scoreline replaced it, so the table looked clickable and
 // was not.
 const tr=/** @type {HTMLElement} */ (e.target).closest('#p-sum .vrow .vline[data-cls]');
 if(tr){const sp=/** @type {HTMLElement} */ (e.target).closest('.cw,.cb'),k=tr.dataset.cls,s=sp?(sp.classList.contains('cw')?'w':'b'):null;setConfirm(CF&&CF.k===k&&CF.s===s?null:{k,s});$$('#p-sum .vrow .vline[data-cls]').forEach(r=>r.classList.toggle('on',!!CF&&r.dataset.cls===CF.k));flt();return}
 // The brand is a link, not a button, and it carries data-nav like the rail items: let it
 // route the same way they do instead of falling through to nothing.
 // The design's segmented controls are <b> elements, not buttons (Settings > Language), so the
 // delegated handler has to accept [data-set] as well or those segments swallow their click.
 // The paste card's heading is a div with role=button, so the handler accepts anything the page
 // presents as a button, not only real <button> elements. Without this the heading swallowed its
 // own click and the card could not be opened from it.
 // The move cells, the mistake rows and the tools rows are divs too: [data-i] and [data-act] are
 // what they carry, and a selector that only took button/a/[role=button] left every one of them
 // dead to the mouse while the arrow keys and the transport buttons still worked.
 const b=/** @type {HTMLElement} */ (e.target).closest('button,a[data-nav],[data-set],[role="button"],[data-i],[data-act]');if(!b)return;if(b.tagName==='A')e.preventDefault();const d=b.dataset;
 if(d.nav==='game'){openLastGame();return}
 if(d.nav){route(d.nav);return}
 if(d.act==='retryeng'){setEngineNote(L('تجري إعادة محاولة تشغيل المحرك…','Trying the desktop engine again…'),false);POOL=[];KIND='';ensureEngine().then(()=>{fillDepth();setEngineNote('',false);toast(L('المحرك يعمل','Desktop engine is running'))}).catch(e=>setEngineNote(L('لا يزال تعذّر تشغيله (','Still not starting (')+desc(e)+')',true));return}
 if(d.sync){refreshAcct(d.sync,true);toast(L('يتم التحديث…','Refreshing…'));return}

 if(d.tab){setTab(d.tab);return}
 const st=/** @type {HTMLElement} */ (e.target).closest('#ststop');
 if(st){cancelAnalysis();return}
 const ag=/** @type {HTMLElement} */ (e.target).closest('#impagain');
 if(ag){doImport();return}
 const sg=/** @type {HTMLElement} */ (e.target).closest('#stgo');
 if(sg){const u=$('#iuser');if(u){u.focus();u.scrollIntoView({block:'center',behavior:'smooth'})}e.preventDefault();return}
 const pt=/** @type {HTMLElement} */ (e.target).closest('#pgntog');
 if(pt){const c=$('#pgnc');c.hidden=!c.hidden;pt.setAttribute('aria-expanded',String(!c.hidden));if(!c.hidden){const t=$('#pgn');if(t)t.focus()}return}
 const ep=/** @type {HTMLElement} */ (e.target).closest('[data-empty-pgn]');
 if(ep){route('home');const pc=$('#pgnc');if(pc)pc.hidden=false;const t2=$('#pgn');if(t2){t2.focus();t2.scrollIntoView({block:'center',behavior:'smooth'})}e.preventDefault();return}
 if(d.s&&b.parentNode.id==='isite'){$$('#isite b').forEach(x=>x.classList.toggle('on',x===b));
  setSite(d.s);$('#iuser').value=SET.me[ISITE]||'';$('#gl').innerHTML='';$('#iprof').innerHTML='';renderImportHint();return}
 if(d.open){openEntry(d.open);return}
 if(d.openCard){openEntry(d.openCard);return}
 if(d.del){dlgDelete(d.del);return}
 if(d.ig!==undefined){const g=IG[+d.ig];$('#pgn').value=g.pgn;analyzeText(g.pgn,{av:{w:g.w.a,b:g.b.a},tc:g.tc,url:g.url,site:ISITE});return}
 if(d.i!==undefined&&!b.dataset.act){mv(+d.i);return}
 if(d.var!==undefined){const k=+d.var;setViewRow(k&&LN?{...LN,k}:null);board();return}
 if(d.ms){setMineSide(d.ms);renderMis();return}
 if(d.x){const X=b.closest('#ln2')?EB:EX;if(d.x==='undo')X.undo();else if(d.x==='reset'){X.reset(X.fen0);X.render();X.analyze()}else if(d.x==='back'){EX.on=false;setRetry(null);EX.note='';board()}else if(d.x==='again')retryAgain();else if(d.x==='next')nextRetry();else if(d.x==='hint')retryHint();else if(d.x==='skip')nextRetry();return}
 if(d.act){const a=d.act;
  if(a==='rejudge'){if(P&&P.pgn)analyzeText(P.pgn,P.meta||{});else toast(L('لا يوجد PGN محفوظ','No saved PGN'));return}
  if(a==='new'){route('home')}else if(a==='train')startRetry(misList());else if(a==='retry1')startRetry([+d.i]);
  else if(a==='explore')startExplore();else if(a==='trainw')startRetry(R.map((r,i)=>i).filter(i=>R[i].loss>=10&&R[i].m.color==='w'));else if(a==='trainb')startRetry(R.map((r,i)=>i).filter(i=>R[i].loss>=10&&R[i].m.color==='b'));
  else if(a==='cpgn')copyTxt(annotated());else if(a==='cfen')copyTxt(curFen());
  else if(a==='tobd'){const f=curFen();BV.grid=fenGrid(f);BV.turn=f.split(' ')[1];BV.ep=f.split(' ')[3]||'-';BV.mode='play';EB.on=true;EB.note='';EB.start(f);route('board')}
  return}
 if(d.a){if(!P||!R)return;const a=d.a;if(a==='s')mv(0);else if(a==='p')mv(cur-1);else if(a==='n')mv(cur+1);else if(a==='e')mv(1e9);else if(a==='f'){setFlip(!flip);board()}
  return}
 if(d.b){const a=d.b;
  if(a==='undo'){if(BV.mode==='play')EB.undo();else bdUndo(true)}
  else if(a==='redo'){if(BV.mode==='play')EB.redo();else bdUndo(false)}
  else if(a==='flip'){BV.flip=!BV.flip;renderBoard()}else if(a==='snd'){SET.snd=!SET.snd;store.set();renderBoard()}
  else if(a==='start'){bdSnap();BV.grid=fenGrid(START);BV.turn='w';BV.ep='-';BV.mode='edit';BV.err='';BV.sel=null;EB.on=false;renderBoard()}
  else if(a==='empty'){bdSnap();BV.grid={};BV.turn='w';BV.ep='-';BV.mode='edit';BV.err='';BV.sel=null;BV.pal=null;EB.on=false;renderBoard()}
  else if(a==='edit'){BV.grid=fenGrid(EB.fen);BV.turn=EB.fen.split(' ')[1];BV.ep=EB.fen.split(' ')[3]||'-';BV.mode='edit';EB.sel=null;EB.on=false;BV.fut=[];renderBoard()}
  else if(a==='go')bdGo();else if(a==='an')bdAnalyse();else if(a==='cfen')copyTxt(($('#fen').value||'').trim()||EB.fen);
  else if(a==='fen'){const f=($('#fen').value||'').trim(),v=new Chess().validate_fen(f);if(v.valid){bdSnap();BV.grid=fenGrid(f);BV.turn=f.split(' ')[1]||'w';BV.ep=f.split(' ')[3]||'-';BV.err=gridErr(BV.grid,BV.turn)}else BV.err=L('ملف FEN غير صالح.','Invalid FEN.');renderBoard()}
  return}
 if(d.palc!==undefined){if(PALDRAG)return;BV.palC=d.palc==='w'?'w':'b';
  // A piece of the other colour selected from the old palette follows the switch.
  if(BV.pal&&BV.pal!=='x'&&BV.pal[0]!==BV.palC)BV.pal=BV.palC+BV.pal[1];
  renderBoard();return}
 if(d.pal!==undefined){if(PALDRAG)return;BV.pal=d.pal||null;BV.sel=null;renderBoard();return}
 if(d.turn){BV.turn=d.turn;renderBoard();return}
 if(d.set){const[k,v]=d.set.split(':');
  if(k==='lang'){SET.lang=v;applyLang()}
  else if(k==='board'){SET.board=v;if(P&&R&&VIEW==='game')board();else render()}
  else if(k==='snd'){SET.snd=v==='1'}
  else if(k==='di'){SET.di=Math.max(0,Math.min(+v,depths().length-1));SET.diChosen=true;const sel=$('#dp');if(sel)sel.selectedIndex=SET.di;store.set();fillDepth();renderSet();return}
  // The switch is saved first: the server reads it when it builds the pool, and /api/info then
  // reports the threads and hash the pool really asked for, so the line above stays true.
  else if(k==='light'){SET.light=v==='1';store.set().then(()=>{POOL=[];KIND='';ENGT='';return ensureEngine()}).then(()=>{fillDepth();renderSet()}).catch(()=>renderSet());return}
  else if(k==='acc'){SET.me.c=($('#sme-c').value||'').trim().toLowerCase();SET.me.l=($('#sme-l').value||'').trim().toLowerCase();toast(L('تم الحفظ','Saved'))}
  else if(k==='restore'){$('#rfile').click();return}
  else if(k==='depthdlg'){dlgDepth();return}
  else if(k==='export'){exportBackup();return}
  else if(k==='wipe'){if(b.dataset.sure){store.wipe().then(()=>{renderSet();renderRecent();toast(L('تم المسح','Deleted'))})}else{b.dataset.sure=1;b.lastChild.textContent=' '+L('هل أنت متأكد؟ اضغط مرة أخرى','Sure? Click again');return}}
  store.set();if(k!=='lang')renderSet();return}
 if(b.id==='igo'){doImport();return}
 if(b.id==='go'){analyzeText($('#pgn').value);return}
 if(b.id==='imore'){doImport(true);return}
 if(b.dataset&&b.dataset.impmore){IMPWIN+=40;renderGames();return}
 if(d.impfold){IMPST.fold=!IMPST.fold;renderGames();return}
 if(b.id==='pup'){dlgPaste();return}
 if(b.dataset&&b.dataset.lang){SET.lang=b.dataset.lang;store.set();applyLang()}
});
// Keyboard path for the segmented controls: the selected option is the one tab reaches, Enter or Space
// picks it, and the arrows walk the group the way a radio group does. The group is direction:ltr, so
// right is always the next option whichever way the page runs.
document.addEventListener('keydown',e=>{
 const t=e.target&&/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('.sg [role="radio"]');if(!t)return;
 const items=[...t.parentNode.querySelectorAll('[role="radio"]')],i=items.indexOf(t);
 const refocus=()=>{const s=/** @type {HTMLElement} */ (document.querySelector('.sg [aria-checked="true"]'));if(s&&s.focus)s.focus()};
 if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();t.click();refocus();return}
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'||e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();const d=(e.key==='ArrowRight'||e.key==='ArrowDown')?1:-1;
  const n=items[(i+d+items.length)%items.length];if(!n)return;n.click();refocus();return}
});
document.addEventListener('input',e=>{const t=/** @type {HTMLInputElement} */ (e.target);if(t.id==='pgn')t.dir=t.value?'ltr':document.documentElement.dir;
 if(t.id==='vol'){SET.vol=+t.value;t.style.setProperty('--volp',(SET.vol*100)+'%');const pv=$('#volpct');if(pv)pv.textContent=Math.round(SET.vol*100)+'%';clearTimeout(VOLT);VOLT=setTimeout(()=>{store.set();sfx('move')},250)}
 else if(t.id==='lsrch'){clearTimeout(SRCHT);SRCHT=setTimeout(renderLib,120)}});
// The depth dialog sets the index and dispatches this event, so this one listener is the single
// path a level is chosen by. It marks the level as the user's: without that, the engine finishing
// its boot a second later would resolve the machine's default over the top of the choice.
$('#dp').addEventListener('change',e=>{SET.di=/** @type {HTMLSelectElement} */ (e.target).selectedIndex;SET.diChosen=true;store.set();syncDD()});
$('#anclr').addEventListener('click',()=>{clearAN();board()});
let TIP=null,TIPT=null,SRCHT=null;
function tipEl(){if(!TIP){TIP=document.createElement('div');TIP.className='tip';document.body.appendChild(TIP)}return TIP}
document.addEventListener('pointerover',e=>{const t=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('[title]');clearTimeout(TIPT);if(!t)return;const txt=t.getAttribute('title');if(!txt)return;
 t.setAttribute('data-tip',txt);t.removeAttribute('title');
 TIPT=setTimeout(()=>{const el=tipEl();el.textContent=txt;el.dataset.show='1';const r=t.getBoundingClientRect();const w=el.offsetWidth;
  let x=Math.round(r.left+r.width/2-w/2);x=Math.max(8,Math.min(x,innerWidth-w-8));el.style.left=x+'px';el.style.top=Math.round(r.bottom+7)+'px'},420)});
document.addEventListener('pointerout',e=>{const t=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('[data-tip]');if(!t)return;clearTimeout(TIPT);if(TIP)TIP.dataset.show='0';t.setAttribute('title',t.getAttribute('data-tip'));t.removeAttribute('data-tip')});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;
 $$('#v-lib .ovm:not([hidden])').forEach(m=>{m.hidden=true;const b2=m.parentNode.querySelector('[data-ov]');if(b2)b2.setAttribute('aria-expanded','false')})});
// The depth control opens a dialog, not a listbox. It used to be a dropdown with a second copy of
// the same click handler behind an early return, so none of that listbox code could ever run: the
// markup it drove is gone with it, and the button says what it actually does.
(function(){const b=$('#ddb');if(!b)return;
 b.addEventListener('click',e=>{e.stopPropagation();dlgDepth()});
})();
function impLock(b){const u=$('#pup');if(u)u.disabled=b;document.querySelectorAll('[data-ig]').forEach(x=>x.disabled=b)}
$('#pfile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';
 if(!f)return;
 if(busy){toast(L('هناك تحليل قيد التشغيل — انتظر أو ألغِه أولًا.','An analysis is already running — wait for it or cancel it first.'));return}
 if(f.size>8e6){toast(L('الملف أكبر من 8 ميجابايت. قسّمه أو الصق النص بدلًا من الملف.','That file is over 8 MB. Split it up, or paste the text instead.'));return}
 const r=new FileReader();
 r.onload=()=>{const t=String(r.result).slice(0,8e6),g=splitPgn(t);$('#pgn').value=g.length>1?'':t;const dq=$('#dlgpgn');if(dq)dq.value=$('#pgn').value;if(g.length>1)refuseMultiGame()};
 r.onerror=()=>toast(L('تعذّرت قراءة هذا الملف.','Could not read that file.'));
 r.readAsText(f)});
$('#iuser').addEventListener('keydown',e=>{if(e.key==='Enter')doImport()});
// The graph is rebuilt with the summary panel, so the click is delegated: the node it lands on
// is a different one after every render.
document.addEventListener('click',e=>{const g=/** @type {HTMLElement} */ (e.target).closest&&/** @type {HTMLElement} */ (e.target).closest('#gr');if(!g||!EV)return;
 const r=g.getBoundingClientRect();mv(Math.round((e.clientX-r.left)/r.width*(EV.length-1)))});
const typing=e=>{const t=e.target;return !!t&&(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)||t.isContentEditable)};
const flipBtn=()=>/** @type {HTMLElement} */ (document.querySelector('[data-a=f]'));
document.addEventListener('keydown',e=>{
 const mod=e.ctrlKey||e.metaKey,k=e.key;
 if(k==='Escape'){if(busy&&ABORT){e.preventDefault();cancelAnalysis();return}if(EX.on&&!RT){EX.on=false;EX.note='';board()}return}
 // #pup is disabled while the import lock is on - a fresh start, or the engine still booting -
 // and a synthetic click on a disabled button is swallowed, so the shortcut did nothing at all.
 // The dialog is opened directly instead; the lock is the dialog's own business.
 if(mod&&(k==='o'||k==='O')){e.preventDefault();dlgPaste();return}
 // route() draws the screen, so focusing on the next line reached an input that was not in the
 // document yet and the caret went nowhere. The focus waits for the frame the render commits in,
 // and tries once more after it in case the list is still being built.
 if(mod&&(k==='f'||k==='F')){e.preventDefault();if(VIEW!=='lib')route('lib');
  const grab=()=>{const s=$('#lsrch');if(s&&s.offsetParent!==null){s.focus();s.select();return true}return false};
  requestAnimationFrame(()=>{if(!grab())setTimeout(grab,80)});return}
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
document.addEventListener('pointerdown',e=>{const b=/** @type {HTMLElement} */ (e.target).closest('.pal button[data-pal]');if(!b||!b.dataset.pal)return;if(e.pointerType==='mouse'&&e.button!==0)return;
 const pid=b.dataset.pal,bd=$('#bd2'),size=bd.getBoundingClientRect().width/8,x0=e.clientX,y0=e.clientY,id=e.pointerId;let g=null,moved=false;
 const mvf=ev=>{if(ev.pointerId!==id)return;if(!moved){if(Math.hypot(ev.clientX-x0,ev.clientY-y0)<5)return;moved=true;g=ghost(pid,size)}g.style.left=ev.clientX+'px';g.style.top=ev.clientY+'px';hover(bd,sqFromPt(bd,ev.clientX,ev.clientY,BV.flip))};
 const up=ev=>{if(ev.pointerId!==id)return;window.removeEventListener('pointermove',mvf);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);if(g)g.remove();hover(bd,null);
  if(moved){PALDRAG=true;const t=ev.type==='pointercancel'?null:sqFromPt(bd,ev.clientX,ev.clientY,BV.flip);if(t&&BV.mode==='edit'){bdSnap();if(pid==='x')delete BV.grid[t];else BV.grid[t]=pid;BV.ep='-';BV.err='';renderBoard()}setTimeout(()=>{PALDRAG=false},50)}};
 window.addEventListener('pointermove',mvf);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up)});
/* ---------- init ---------- */
/* The knight in the credit is the board's own knight, drawn as a vector with depth: a gradient
   body, a highlight where the light falls, a shadow where it does not, and no stroke anywhere.
   Three treatments are kept here because he chooses the mark, not me: 'A' polished, 'B' faceted,
   'C' glossy with a gold edge. They share one palette (the logo's greens, with the credit's gold
   as the accent) and one silhouette, so switching is the constant below and nothing else. */
const KNIGHT='B';
const KN_HEAD='M25.192 23.015c-.1654 6.9672-11.758 5.2189-11.516 18.104l22.86.1184c-2.094-6.442 9.69-25.16-11.931-32.258v-.0001s-2.4381-2.601-5.9655-2.8237l.2227 3.5347-4.5583 4.5816c-2.6294 3.1455-8.7347 8.3784-7.7513 9.6111 3.1158 5.3041 6.3306 4.4316 6.3306 4.4316 4.2418-4.5433 5.8193-2.0894 12.309-5.2997z';
const KN_BASE='M25 36.457s-9.1309.048-11.691 1.6192c-1.7273 1.0602-2.1348 3.6514-1.8998 6.3237h27.182c.235-2.6723-.1725-5.2636-1.8999-6.3237-2.5597-1.5711-11.691-1.6192-11.691-1.6192z';
const KN_ART={
 A:`<defs>
 <linearGradient id="kg" x1="0" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#A6EC7E"/><stop offset=".42" stop-color="#54BA45"/><stop offset="1" stop-color="#124F26"/></linearGradient>
 <linearGradient id="kh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <clipPath id="kclip"><path d="${KN_HEAD}"/><path d="${KN_BASE}"/></clipPath></defs>
 <g clip-path="url(#kclip)"><rect width="50" height="50" fill="url(#kg)"/>
 <ellipse cx="19" cy="11" rx="13" ry="9" fill="url(#kh)"/>
 <ellipse cx="30" cy="30" rx="14" ry="12" fill="#0B2416" opacity=".22"/>
 <rect y="41" width="50" height="9" fill="#0B2416" opacity=".45"/>
 <rect y="40.4" width="50" height="1" fill="#C8F5A6" opacity=".5"/></g>`,
 B:`<defs>
 <linearGradient id="kg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C6F79B"/><stop offset="1" stop-color="#5AC24A"/></linearGradient>
 <linearGradient id="kg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4FB43F"/><stop offset="1" stop-color="#227F32"/></linearGradient>
 <linearGradient id="kg3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1D6B2C"/><stop offset="1" stop-color="#0C3A18"/></linearGradient>
 <linearGradient id="kg4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3E9A3C"/><stop offset="1" stop-color="#0B2C13"/></linearGradient>
 <clipPath id="kclip"><path d="${KN_HEAD}"/><path d="${KN_BASE}"/></clipPath></defs>
 <g clip-path="url(#kclip)"><rect width="50" height="50" fill="url(#kg2)"/>
 <polygon points="0,0 31,0 24,25 0,33" fill="url(#kg)"/>
 <polygon points="31,0 50,0 50,28 31,21 24,25" fill="url(#kg2)"/>
 <polygon points="0,33 24,25 31,39 0,50" fill="url(#kg3)"/>
 <polygon points="31,21 50,28 50,50 31,39" fill="url(#kg4)"/>
 <polygon points="11,5 25,1 21,13 13,15" fill="#fff" opacity=".34"/>
 <polygon points="0,33 24,25 26,29 2,37" fill="#E6D26A" opacity=".28"/>
 <rect y="41" width="50" height="9" fill="#08200F" opacity=".55"/></g>`,
 C:`<defs>
 <radialGradient id="kg" cx=".34" cy=".22" r=".92"><stop offset="0" stop-color="#D6FFB0"/><stop offset=".38" stop-color="#63C851"/><stop offset=".78" stop-color="#1E7A31"/><stop offset="1" stop-color="#0A3A1A"/></radialGradient>
 <linearGradient id="kgo" x1="0" y1="0" x2="1" y2=".6"><stop offset="0" stop-color="#FFF3B0" stop-opacity="0"/><stop offset=".55" stop-color="#E6D26A" stop-opacity=".85"/><stop offset="1" stop-color="#FFF3B0" stop-opacity="0"/></linearGradient>
 <clipPath id="kclip"><path d="${KN_HEAD}"/><path d="${KN_BASE}"/></clipPath></defs>
 <g clip-path="url(#kclip)"><rect width="50" height="50" fill="url(#kg)"/>
 <ellipse cx="18" cy="9" rx="11" ry="6.5" fill="#fff" opacity=".55"/>
 <ellipse cx="16" cy="7.5" rx="5" ry="3" fill="#fff" opacity=".8"/>
 <path d="M8 25s.6 1.1-1.1-1.6c.6-2 8.3-9.1 12.4-13.5" fill="none" stroke="url(#kgo)" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>
 <ellipse cx="33" cy="33" rx="15" ry="13" fill="#06200F" opacity=".3"/>
 <rect y="41" width="50" height="9" fill="#061E0D" opacity=".55"/>
 <rect y="40.6" width="50" height="1.1" fill="#E6D26A" opacity=".45"/></g>`};
function drawSign(){const svg=$('#pk');
 if(svg){svg.setAttribute('viewBox','0 0 50 50');svg.innerHTML=KN_ART[KNIGHT]||KN_ART.A;svg.style.shapeRendering='geometricPrecision'}}
(async()=>{drawSign();await store.load();setSite('c');syncNavGame();
 $('#iuser').value=SET.me.c||'';applyLang();renderMe();route('home');loadSounds();ensureEngine().then(()=>{fillDepth();if(VIEW==='set')renderSet()}).catch(()=>{})})();

/* ---------- dialogs ----------
   The design's modal surface, used where the app used to act straight away or open a dropdown:
   analysis depth, paste/upload a PGN, delete a game, restore a backup. */
let DLGON=false;
function dlgOpen(html,mount){
 const r=$('#dlgroot'),p=$('#dlgpanel');if(!r||!p)return;
 p.innerHTML=html;r.hidden=false;DLGON=true;document.body.classList.add('dlgopen');
 const f=p.querySelector('[data-autofocus]');if(f)setTimeout(()=>{try{f.focus()}catch(e){}},40);
 if(mount)mount(p);
}
function dlgClose(){const r=$('#dlgroot');if(r)r.hidden=true;DLGON=false;document.body.classList.remove('dlgopen')}
function dlgWire(p){
 p.querySelectorAll('[data-dlgclose]').forEach(b=>b.addEventListener('click',dlgClose));
}
document.addEventListener('click',e=>{
 if(!DLGON)return;
 if(e.target&&/** @type {HTMLElement} */ (e.target).hasAttribute&&/** @type {HTMLElement} */ (e.target).hasAttribute('data-scrim'))dlgClose();
},true);
document.addEventListener('keydown',e=>{if(DLGON&&e.key==='Escape'){e.stopPropagation();dlgClose()}},true);

/* The four dialogs, markup and classes copied from design/html/Dialogs.html. Nothing is
   re-styled here: .dlg, .tl, .sm, .in, .bt, .pb, .dn, .gr, .ro, .rd, .nm and .n come from the
   design's own stylesheet (css/ios.css). */
const DLG_T=(ar,en)=>L(ar,en);
function dlgDepth(){
 const s=$('#dp');if(!s)return;
 const rows=[...s.options].map((o,i)=>{
  const v=+o.value,b=BUDGET&&BUDGET[v]?` · ${DLG_T('حوالي','about')} <span class="n">${(BUDGET[v]/1000).toFixed(1)}s</span> ${DLG_T('للنقلة','per move')}`:'';
  return `<div class="ro k" style="padding:0 4px;min-height:54px;border-bottom:0"><i class="rd${i===s.selectedIndex?' on':''}" data-di="${i}"></i><div class="fx"><div class="nm">${esc(o.text.split(' (')[0])}</div><div class="sm">${DLG_T('عمق','Depth')} <span class="n">${v}</span>${b}</div></div></div>`;
 }).join('');
 dlgOpen(`<div class="tl" style="font-size:18px;margin-bottom:6px">${DLG_T('عمق التحليل','Analysis depth')}</div>
  <div style="margin-top:6px" data-opts>${rows}</div>
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="bt" data-dlgclose>${DLG_T('إلغاء','Cancel')}</button><button class="bt pb" data-done>${DLG_T('تم','Done')}</button></div>`,p=>{
  p.querySelectorAll('[data-di]').forEach(el=>el.addEventListener('click',()=>{
   s.selectedIndex=+el.dataset.di;s.dispatchEvent(new Event('change'));
   p.querySelectorAll('[data-di]').forEach(x=>x.classList.toggle('on',x===el));
  }));
  p.querySelector('[data-done]').addEventListener('click',()=>{dlgClose();if(VIEW==='set')renderSet()});
  dlgWire(p);
 });
}

function dlgPaste(){
 const t=$('#pgn');
 dlgOpen(`<div class="tl" style="font-size:18px;margin-bottom:6px">${DLG_T('ألصق PGN أو ارفع ملف','Paste a PGN or upload a file')}</div>
  <textarea class="in" id="dlgpgn" aria-label="PGN" spellcheck="false" style="width:100%;height:110px;padding:10px 12px;resize:none;font:400 13px ui-monospace,Consolas,monospace;margin-top:8px">${t?esc(t.value):''}</textarea>
  <div class="sm" style="margin-top:8px">${DLG_T('ملف يحتوي على أكثر من لعبة سيُرفض. افتح لعبة واحدة في كل مرة.','A file with more than one game is refused. Open one game at a time.')}</div>
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="bt" data-up>${DLG_T('رفع ملف','Upload file')}</button><span class="fx"></span><button class="bt" data-dlgclose>${DLG_T('إلغاء','Cancel')}</button><button class="bt pb" data-analyze>${DLG_T('حلّل اللعبة','Analyze game')}</button></div>`,p=>{
  p.querySelector('[data-up]').addEventListener('click',()=>{const f=$('#pfile');if(f)f.click()});
  p.querySelector('[data-analyze]').addEventListener('click',()=>{
   const box=p.querySelector('#dlgpgn');if(t&&box)t.value=box.value.trim();
   dlgClose();const g=$('#go');if(g)g.click();
  });
  dlgWire(p);
 });
}

function dlgDelete(id){
 const g=(DB.games||[]).find(x=>x.id===id);
 dlgOpen(`<div class="tl" style="font-size:18px;margin-bottom:6px">${DLG_T('أتحذف هذه اللعبة؟','Delete this game?')}</div>
  <div class="sm" style="line-height:1.7">${DLG_T('ستُحذف اللعبة وتحليلها من جهازك ولن تتمكّن من استرجاعهما. إن أردت نسخة، فأنشئ نسخة احتياطية أولًا.','The game and its analysis will be removed from your device and cannot be recovered. If you want a copy, make a backup first.')}</div>
  ${g?`<div class="gr" style="margin-top:10px"><div class="ro" style="min-height:46px;border-bottom:0"><div class="fx"><div class="nm"><span class="n">${esc(g.w)}</span> ${DLG_T('ضد','vs')} <span class="n">${esc(g.b)}</span></div></div></div></div>`:''}
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="bt" data-dlgclose>${DLG_T('إلغاء','Cancel')}</button><button class="bt dn" data-ok>${DLG_T('احذف','Delete')}</button></div>`,p=>{
  p.querySelector('[data-ok]').addEventListener('click',()=>{dlgClose();store.del(id).then(()=>{renderLib();renderRecent()})});
  dlgWire(p);
 });
}

function dlgRestore(name,count,run){
 dlgOpen(`<div class="tl" style="font-size:18px;margin-bottom:6px">${DLG_T('استعادة من نسخة احتياطية','Restore from a backup')}</div>
  <div class="gr" style="margin-top:8px"><div class="ro" style="min-height:52px"><div class="fx"><div class="nm n">${esc(name)}</div><div class="sm"><span class="n">${count}</span> ${DLG_T(count===1?'لعبة بتحليلاتها':'ألعاب بتحليلاتها',count===1?'game with its analysis':'games with their analysis')}</div></div></div></div>
  <div class="sm" style="margin-top:10px">${DLG_T('ستُضاف هذه الألعاب إلى مكتبتك.','These games will be added to your library.')}</div>
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="bt" data-dlgclose>${DLG_T('إلغاء','Cancel')}</button><button class="bt pb" data-ok>${DLG_T('استعادة','Restore')}</button></div>`,p=>{
  p.querySelector('[data-ok]').addEventListener('click',()=>{dlgClose();run()});
  dlgWire(p);
 });
}

/* The usernames save themselves: Settings has no Save button in the design, and the row sat
   half under the window edge. Leaving the field is the commit. */
document.addEventListener('change',e=>{
 const t=e.target;if(!t||!t.id||!/^sme-/.test(t.id))return;
 const c=$('#sme-c'),l=$('#sme-l');
 // A handle is letters, digits, dash and underscore. A display name is not a handle, and the
 // app used to store one and then blame the site for the 400 it got back.
 const H=/^[A-Za-z0-9_-]{2,40}$/;
 const bad=[['#sme-c',c],['#sme-l',l]].filter(([,e])=>e&&e.value.trim()&&!H.test(e.value.trim()));
 if(bad.length){bad.forEach(([q])=>$(q).setAttribute('aria-invalid','true'));
  const site=bad[0][0]==='#sme-c'?'Chess.com':'Lichess';
  toast(L('اسم مستخدم '+site+' غير صالح — الأحرف والأرقام والشرطة فقط، بلا مسافات.','That '+site+' username is not a valid handle — letters, digits, dash and underscore, no spaces.'));return}
 ['#sme-c','#sme-l'].forEach(q=>{const e=$(q);if(e)e.removeAttribute('aria-invalid')});
 SET.me.c=c?c.value.trim().toLowerCase():SET.me.c;
 SET.me.l=l?l.value.trim().toLowerCase():SET.me.l;
 store.set();toast(L('تم الحفظ','Saved'));
},true);

// What the bootstrap and the frame use. Everything else in this file is private to it.
export { $, DB, L, CNTn, D, nm, gameHeader, board, graph, mv, OP, opInit, P, SET, cur };
