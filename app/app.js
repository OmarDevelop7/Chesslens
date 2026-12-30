/* global Chess */
import { CLS, winPct, wpf, lossPct, judgeRow, judgeOne, gameAccuracy, hasLine } from './js/domain/judge.js';
import { pickBestWorst, explainMove } from './js/domain/explain.js';
import { rowGame } from './js/domain/import-filter.js';
import * as CLStats from './js/domain/stats.js';
import * as CLOpenings from './js/domain/openings.js';
import { CLUI } from './clui.js';
import {
  SET, DB, AN, ERRS, P, cur, VIEW, TAB, EV, R, RT, LN, vr, flip, MS, CF, DEPTH, ISITE, IG,
  setGame, setCur, setView, setTabValue, setEV, setRows, setRetry, setLine, setViewRow,
  setFlip, setMineSide, setConfirm, setDepth, setSite, levelFor,
} from './js/state/store.js';
import { D, L, setLang, CNTn } from './js/i18n/index.js';

const VERSION=(/** @type {HTMLElement} */ (document.querySelector('meta[name=cl-version]'))||{}).content||'';
import { $, $$, esc } from './js/ui/dom.js';
import { ic, pcs, chev } from './js/ui/icons.js';
import { sqFromPt } from './js/board/geometry.js';
import { drawBoard, promoLayer, setEval, animMove, boardStatus, ghost, clearAN, toggleANSq, attachDrag, hover, isPalDragging, setPalDragging } from './js/board/view.js';
import { fenGrid, epOk, gridFen } from './js/domain/fen.js';
import { parse, mat, losesMaterial } from './js/domain/pgn.js';
import { api } from './js/services/api.js';
import { toast } from './js/ui/toast.js';
import { copyTxt } from './js/ui/clipboard.js';
import { desc } from './js/util/errors.js';
import { byNewest, fmtDate, nameRating } from './js/util/format.js';
import { CL, cln, ORDER, bdg, evTxt } from './js/domain/labels.js';
import { shortcutFor } from './js/input/shortcuts.js';
import { countUpAll } from './js/ui/countup.js';
import { renderLib, wireLibrary } from './js/views/library.js';
import { renderStats, wireStats, refreshAcct } from './js/views/stats.js';
import { renderSet, exportBackup, wireSettings } from './js/views/settings.js';
import { renderGames, doImport, splitPgn, refuseMultiGame, wireImport, IMPST } from './js/views/import.js';
import { store } from './js/services/library-store.js';
import { paintEngineNote, setEngineNote } from './js/ui/engine-note.js';
import { BUDGET, mainBudget, recheckDepth, recheckBudget } from './js/domain/budget.js';
import { engineName } from './js/services/engine-name.js';
import { avatar } from './js/ui/avatar.js';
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
   js/domain/judge.js, imported at the top of this file: it is pure arithmetic, and keeping it in a
   file of its own is what lets test/analysis.test.js check it against known values. */
/* The flip itself, without the fade: everything that has to happen in the frame the direction
   changes. */
function flipLang(){setLang(SET.lang);const ar=SET.lang==='ar';document.documentElement.lang=SET.lang;document.documentElement.dir=ar?'rtl':'ltr';
 // One missing key used to throw in the middle of this loop and leave the page half translated:
 // the keys before it in Arabic, the keys after it still in English. A key with no entry keeps the
 // word it already has instead.
 const tx=(k,i)=>D[k]&&D[k][i]!=null?D[k][i]:null;
 $$('[data-l]').forEach(e=>{const t=tx(e.dataset.l,ar?0:1);if(t!=null)e.textContent=t});
 $$('[data-lp]').forEach(e=>{const t=tx(e.dataset.lp,ar?0:1);if(t!=null)e.placeholder=t});
 $$('[data-lt]').forEach(e=>{const t=tx(e.dataset.lt,ar?0:1);if(t!=null)e.title=t});
// Attributes carry words too: an Arabic screen with an English aria-label reads as English to
// anyone on a screen reader. They are set here, with the rest of the language.
const A=[['#appnav',ar?'التنقل':'Main'],['#iuser',ar?'اسم المستخدم':'username'],['.tbgear',ar?'الإعدادات':'Settings'],['#anclr',ar?'امسح الأسهم':'Clear arrows']];
A.forEach(([q,t])=>{const e=$(q);if(e)e.setAttribute('aria-label',t)});
$('#pgn').dir=$('#pgn').value?'ltr':document.documentElement.dir;syncNavGame();fillDepth();paintEngineNote();renderRecent();if(IG.length)renderGames();else renderImportHint();if(P&&R)renderGameAll();render();syncNavPill(true)}
/* A language change used to be a cut: the page laid itself out in the other direction between two
   frames and the eye caught the mirror. Now the shell fades out first, the flip happens while it is
   invisible, and it fades back in - one opacity, both ways, nothing sliding sideways. At Off it is
   the old single-frame swap, which is what Off means. */
let LANGTOK=0;
const applyLang=(instant)=>{
 if(instant){flipLang();return}
 const tok=++LANGTOK;
 document.body.classList.add('langswap');
 setTimeout(()=>{
  if(tok!==LANGTOK)return;
  flipLang();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(tok===LANGTOK)document.body.classList.remove('langswap')}));
 },120);
};
/* ---------- icons / pieces ---------- */
// SAN is LTR content: inside an RTL sentence the trailing '+' jumps to the front unless the
// move is isolated, so every move printed inside a sentence goes through here.
function fig(san,col,num){let s,m=/^([KQRBN])(.*)$/.exec(san);
 if(m)s=pcs(col+m[1])+esc(m[2]);else if(/^O-O/.test(san))s=pcs(col+'K')+esc(san);else s=pcs(col+'P')+esc(san);
 return `<span class="san">${num?esc(num)+' ':''}${s.replace(/=([QRBN])/g,(_,p)=>'='+pcs(col+p))}</span>`}
const pnum=i=>Math.ceil((i+1)/2)+(P.moves[i].color==='w'?'.':'…');
// The nine verdicts, in both languages. Feminine because the noun the reader supplies is
// نقلة; the wording follows what Arabic chess review products already use.
/* ---------- unhandled rejections ---------- */
// A cancelled request is not an error to report: the engine answers an abort with code 'aborted',
// and a rejection nobody caught for a search the reader cancelled is noise, not a fault.
window.addEventListener('unhandledrejection',e=>{const r=e.reason;if(r&&r.code==='aborted')e.preventDefault()});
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
  try{const url=await mkURL(kind),k=kind==='asm'?Math.min(n,2):n;POOL=await Promise.all(Array.from({length:k},()=>spawn(url)));KIND=kind;const nm=await engineName(POOL[0]);ENGT=(nm||(kind==='wasm'?'Stockfish 19 Lite':'Stockfish 10'))+` · ${k} thread${k===1?'':'s'}`;return}
  catch(e){ERRS.push(kind+': '+desc(e));POOL.forEach(w=>w.terminate&&w.terminate());POOL=[]}}
 throw new Error('engine')}
let ENGT='',ABORT=null;const WPEND=new Set();
// How much searching this machine can pay for. The classification pass sizes its
// per-position budget and its whole-stage cap from this, so a laptop with several
// cores gets a real search and a weak machine still finishes.
let CORES=1,JUDGE_D=0,SECURE=false;
// What protects the library's key: {form:'os'|'raw', migration:'...', created:bool}, words only. The
// settings screen prints the warning from this, and a library created without a credential store says
// so once, on the launch that created it, instead of on every launch.
let KEYPROT=/** @type {any} */ (null);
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
// The desktop engine gets more than one chance. A single failed /api/info used to end it for the
// rest of the session: the app dropped to the in-page engine and stayed there, so one slow boot (a
// busy disk, an antivirus scan, a machine coming back from sleep) cost every later analysis. The
// attempts are bounded and spaced, the real reason is logged where a bug report can find it, and
// the sentence the reader sees is the one the Retry button already raises.
const NATIVE_WAIT=[400,1200,2500];
let NATIVE_TIMER=/** @type {any} */ (0),NATIVE_FAILS=0,NATIVE_WHY='';
async function startNative(){
 const j=await api('/api/info');
 if(!j.name)throw new Error((j&&j.message)||'the engine is not running');
 POOL=Array.from({length:Math.max(1,Math.min(8,j.pool||1))},()=>({native:true}));KIND='native';SECURE=!!j.secure;KEYPROT=j.key||null;
 noteNewRawKey();
 const th=n=>n+(n===1?' thread':' threads');
 CORES=Math.max(1,j.cores||j.threads||1);
 ENGT=(j.pool>1?`${j.name} · ${j.pool}×${th(j.threads)} · ${j.hash}MB`:`${j.name} · ${th(j.threads)} · ${j.hash}MB`);
 return j}
/* The one unprompted telling about the key: this launch created the library and there was no
   credential store to hold its key. Every later launch is quiet - Settings carries the warning from
   then on - because a sentence that repeats on every start stops being read. */
function noteNewRawKey(){
 if(!KEYPROT||!KEYPROT.created||KEYPROT.form!=='raw')return;
 toast(L('حماية المفتاح محدودة — مفتاح التشفير محفوظ على هذا الجهاز دون حماية من نظام إدارة بيانات الاعتماد. التفاصيل في الإعدادات.','Limited key protection — the encryption key is stored on this device without the system credential store. Details in Settings.'),5000);
}
async function initPool(){
 for(let i=0;i<=NATIVE_WAIT.length;i++){
  if(i)await new Promise(r=>setTimeout(r,NATIVE_WAIT[i-1]));
  try{await startNative();NATIVE_FAILS=0;autoLevel();setEngineNote(ENGT,false);return}
  catch(e){NATIVE_FAILS++;NATIVE_WHY=desc(e);ERRS.push('native attempt '+(i+1)+': '+desc(e));console.warn('desktop engine attempt '+(i+1)+' failed:',desc(e))}
 }
 setEngineNote(NATIVE_WHY||'',true);
 await initInline();autoLevel();watchForNative()}
// On the in-page engine the app keeps asking for the desktop one in the background - after 15s, then
// further apart, up to two minutes - and takes it back the moment it answers. It never switches
// under a running analysis: one game's numbers have to come from one engine.
function watchForNative(){
 clearTimeout(NATIVE_TIMER);
 const wait=Math.min(120000,15000*Math.pow(2,Math.max(0,NATIVE_FAILS-3)));
 NATIVE_TIMER=setTimeout(async()=>{
  if(KIND==='native')return;
  if(busy){watchForNative();return}
  try{await startNative();NATIVE_FAILS=0;autoLevel();fillDepth();setEngineNote(ENGT,false);toast(L('محرك سطح المكتب يعمل الآن','The desktop engine is running now'))}
  catch(e){NATIVE_FAILS++;NATIVE_WHY=desc(e);ERRS.push('native retry: '+desc(e));watchForNative()}
 },wait)}
let EP=null;const ensureEngine=()=>POOL.length?Promise.resolve():(EP=EP||initPool().finally(()=>EP=null));
function an(w,fen,d,mt,only){
 const key=fen+'|'+d+'|'+(mt||0)+(only?'|'+only:'');if(CACHE.has(key))return Promise.resolve(CACHE.get(key));
 const g=new Chess(fen);
 if(g.game_over())return Promise.resolve([{cp:g.in_checkmate()?(g.turn()==='w'?-1e4:1e4):0,pv:[]}]);
 if(w.native){
  const post=()=>api('/api/analyze',{method:'POST',body:JSON.stringify({fen,depth:d,movetime:mt||0,searchmoves:only||''})}).then(L=>{cacheSet(key,L);return L});
  // The engine process can die in the middle of a game: an OOM kill, a crash, a machine going to
  // sleep. One restart and one repeat of this position is the difference between losing the whole
  // analysis and finishing it, and the position is the same one, so the result still belongs to it.
  return post().catch(async e=>{
   // Cancelling a search is not the engine dying. /api/stop answers 409 {error:'aborted'}, which
   // arrives here as code 'aborted'; treating it as a crash pushed a false error, emptied the pool
   // and re-issued the search the reader had just cancelled.
   if(e&&e.code==='aborted')throw e;
   ERRS.push('native analyze: '+desc(e));console.warn('desktop engine died under an analysis:',desc(e));
   POOL=[];KIND='';await ensureEngine();
   if(KIND!=='native')throw e;
   return post()})}
 const sg=g.turn()==='w'?1:-1;
 return new Promise((ok,no)=>{const Ls=[];WPEND.add(no);
  const h=e=>{const t=e.data;if(typeof t!=='string')return;
   if(t.startsWith('info')&&t.includes(' pv ')&&!/bound/.test(t)){
    const k=+(/multipv (\d+)/.exec(t)||[0,1])[1],m=/score (cp|mate) (-?\d+)/.exec(t);if(!m)return;
    let v=+m[2];if(m[1]==='mate')v=v>0?1e4-v:-1e4-v;Ls[k-1]={cp:v*sg,pv:t.split(' pv ')[1].trim().split(' ')}}
   else if(t.startsWith('bestmove')){clearTimeout(guard);w.removeEventListener('message',h);WPEND.delete(no);const o=Ls.filter(Boolean),r=o.length?o:[{cp:0,pv:[]}];cacheSet(key,r);ok(r)}};
  const guard=setTimeout(()=>{try{w.removeEventListener('message',h)}catch(_){}WPEND.delete(no);no(Object.assign(new Error('engine stopped'),{code:'engine_dead'}))},30000+d*3000+(mt||0)*2);
  w.addEventListener('message',h);w.postMessage('position fen '+fen);w.postMessage('go depth '+d+(only?' searchmoves '+only:'')+(mt?' movetime '+mt:''))})}
// A cancelled search has no answer, so it is not a result. /api/stop answers 409 {error:'aborted'},
// which arrives here as code 'aborted', and the stage that asked for the search already stops on
// that code through CANC(). Turning it into CANC() at the four awaits inside a stage keeps one
// cancellation signal in the app: the abort ends the stage the way a stop does, instead of being
// read as a line of evaluations or as a crash.
const anOrCancel=p=>p.catch(e=>{if(e&&e.code==='aborted')throw CANC();throw e});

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
  const L=await anOrCancel(an(POOL[0],p.fens[i],depth,bud));
  const mv=p.moves[i];
  if(L[0]&&mv){const u=mv.uci,top=(L[0].pv||[])[0],alt=(L[1]&&L[1].pv||[])[0];
   if(u===top)L.played=L[0].cp;
   else if(u===alt)L.played=L[1].cp;
   else{const one=await anOrCancel(an(POOL[0],p.fens[i],depth,bud,u));L.played=one&&one[0]?one[0].cp:null}}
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
  const L=await anOrCancel(an(w,fens[i],d,mt));
  if(moves&&moves[i]&&hasLine(L)){const u=moves[i].uci,top=(L[0].pv||[])[0],alt=(L[1]&&L[1].pv||[])[0];
   if(u===top)L.played=L[0].cp;else if(u===alt)L.played=L[1].cp;
   // The played move's own search can come back with no line at all, and the protocol's
   // {cp:0,pv:[]} placeholder is not a score. Recording it judged the move against a fabricated
   // dead-equal position; unknown is the honest answer, and evaluate() then refuses to judge it.
   else{const p=await anOrCancel(an(w,fens[i],d,mt,u));L.played=hasLine(p)?p[0].cp:null}}
  out[i]=L;if(tk&&tk.stop)throw CANC();onp(++done)}};
 await Promise.all(POOL.map(step));return out}
// Hard per-position time cap in ms, by level. The time is what buys depth: on the shipped engine
// 15s reaches 29 on a middlegame position, so Max is a ceiling the search gets close to and does
// not always touch. Four levels, four values, and the four labels line up with them one to one.
// The desktop engine tops out at 30; the in-page one keeps its own short ladder, because a wasm
// search that asks for 30 finishes long after the reader has given up.
const depths=()=>KIND!=='wasm'&&KIND!=='asm'?[18,22,26,30]:[12,14,16,18];
function fillDepth(){const s=$('#dp'),d=depths(),cap=KIND!=='wasm'&&KIND!=='asm';
 // Four names for four values, in both engines: the list and the names have to be the same
 // length, or the last levels print as "undefined" next to a real number.
 const n=[L('سريع','Fast'),L('متوازن','Balanced'),L('قوي','Strong'),L('أقصى','Max')];s.innerHTML=d.map((v,i)=>`<option value="${v}"${i===SET.di?' selected':''}>${n[i]} (${cap?(BUDGET[v]/1000).toFixed(1)+'s · '+v:v})</option>`).join('');syncDD()}
// The analyse button carries the level's own words, read from the state (SET.di) every time the
// level control is drawn: a label painted by the click would be lost on the next render, which is the
// fault that took the site segment and the verdict frame out earlier tonight.
const GO_KEY=['go_fast','go_bal','go_strong','go_max'];
function syncDD(){const s=$('#dp'),lab=$('#ddlab'),m=$('#ddm');if(!s||!lab||!m)return;const o=[...s.options];const cur=s.selectedIndex<0?0:s.selectedIndex;lab.textContent=o[cur]?o[cur].textContent:'';
 const g=$('#go span[data-l]');if(g){const k=GO_KEY[cur]||'go';g.dataset.l=k;g.textContent=D[k][SET.lang==='ar'?0:1]}m.innerHTML=o.map((op,i)=>`<button type="button" role="option" data-di="${i}" aria-selected="${i===cur}"><span>${esc(op.textContent)}</span><svg class="i tick"><use href="#i-check"/></svg></button>`).join('')}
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

// The result of a finished position in one line, for the board's own note line.
function endText(end){
 const ar=SET.lang==='ar';
 const why=(REASON[end.k]||REASON.end)[ar?0:1];
 if(end.w==='d')return L('تعادل','Draw')+' '+why;
 const w=end.w==='w'?L('الأبيض','White'):L('الأسود','Black');
 return L('انتهت اللعبة','Game over')+' — '+w+' '+L('فاز','wins')+' '+why}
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

/* ---------- explorer (what-if analysis) ---------- */
const START='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
class Explorer{
 constructor(c){this.c=c;this.on=false;this.note='';this._lnVis=false;this.reset(START)}
 reset(fen){this.lock=false;this.fen0=fen;this.fen=fen;this.hist=/** @type {any[]} */ ([]);this.fut=/** @type {any[]} */ ([]);this.lm=null;this.sel=null;this.cp=null;this.lines=null;this.raw=null;this.tok=0;this.status=''}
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
 push(m,g){this.fut=[];
 // The position before the move goes on the record with the move: a verdict is a claim about a move
 // in a position, so both halves have to survive undo, redo and the next move being played.
 const before=this.fen,rawBefore=this.raw,legal=(()=>{try{return new Chess(before).moves().length}catch(e){return 0}})();
 this.hist.push({san:m.san,color:m.color,from:m.from,to:m.to,uci:m.from+m.to+(m.promotion||''),fen:g.fen(),fenBefore:before,rawBefore,legal,judge:null});
 this.fen=g.fen();this.lm={from:m.from,to:m.to};snd(m);
  const end=boardStatus(this.fen).end||null;sndEnd(end,this.fen);
  /* The board said a game was over only with a badge and a sound. On the free board that left him
     looking at a mated king with the check glow on it and nothing that said the game had ended, so
     the result is written where the board already speaks: the note line under it. It goes when the
     player takes the move back or plays on from another position. */
  if(end){this.note=endText(end);this.endNote=true}
  else if(this.endNote){this.note='';this.endNote=false}
  this.render(true);if(this.c.onMove)this.c.onMove(m,this);else this.analyze();if(this.c.sync)this.c.sync(this)}
 undo(){if(this.lock||!this.hist.length)return;this.fut.push(this.hist.pop());const l=this.hist[this.hist.length-1];this.fen=l?l.fen:this.fen0;this.lm=l?{from:l.from,to:l.to}:null;this.sel=null;this.render();this.analyze();if(this.c.sync)this.c.sync(this)}
 redo(){if(this.lock||!this.fut.length)return;const h=this.fut.pop();this.hist.push(h);this.fen=h.fen;this.lm={from:h.from,to:h.to};this.sel=null;this.render(true);this.analyze();if(this.c.sync)this.c.sync(this)}
 async analyze(){const tk=++this.tok;this.status='load';this.render();
  try{await ensureEngine();if(tk!==this.tok)return;const Ls=await an(POOL[0],this.fen,Math.min(DEPTH,18),1200);if(tk!==this.tok)return;
   this.cp=Ls[0].cp;this.raw=Ls;this.lines=Ls.map(l=>({cp:l.cp,pv:pvSan(this.fen,l.pv)}));this.status=''}catch(e){this.status=e&&e.code==='aborted'?'':'err'}
  if(tk===this.tok)this.render();
  if(tk===this.tok)this.judgeLast(tk)}
 // The move that produced this position, judged with the same maths the game analysis uses
 // (judgeOne), from the position before it and the position after: no second classifier.
 /**
  * Judge the move that produced the position on the board and hang the verdict on its history entry.
  * @param {number} tk the analysis token this search belongs to; a newer search makes this one stale
  * @returns {Promise<void>}
  */
 async judgeLast(tk){
  const e=/** @type {any} */ (this.hist.slice(-1)[0]||null),raw=/** @type {any[]} */ (this.raw);
  if(!e||e.judge||!raw||!raw.length)return;
  try{
   /** @type {any[]} */
   let before=e.rawBefore;
   if(!before){before=/** @type {any[]} */ (await an(POOL[0],e.fenBefore,Math.min(DEPTH,18),900));if(tk!==this.tok)return}
   const b0=before&&before[0];
   if(!b0)return;
   const sg=e.color==='w'?1:-1,cpBest=sg*b0.cp,cpPlayed=sg*raw[0].cp;
   const j=judgeOne({uci:e.uci,best:(b0.pv||[])[0]||'',legalCount:e.legal,forced:e.legal<=1,isRecapture:false,sacrifice:false,
    wBefore:winPct(cpBest),wAfter:winPct(cpPlayed),cpBest,cpPlayed,
    alts:before.map(l=>({uci:(l.pv||[])[0]||'',w:winPct(sg*l.cp)}))});
   e.judge={k:j.k,cp:raw[0].cp,loss:j.loss};
  }catch(err){e.judge={k:'none',cp:raw&&raw[0]?raw[0].cp:0,loss:0}}
  if(tk===this.tok)this.render()}
 render(anim){const c=this.c,fl=c.flip(),gr=fenGrid(this.fen),st=boardStatus(this.fen),K=kingsOf(gr),tg=this.sel?new Set(this.movesFor(this.sel).map(m=>m.to)):null;
  // The move that landed, and what the engine thinks of the position it landed in: the badge
  // belongs to the destination square, so it travels with the board when it is flipped and it
  // cannot be drawn outside the board on an edge file. The number is White's point of view,
  // the same as the eval bar beside it.
  const wcp=this.cp;   // the lines the page keeps are already White's point of view, like the eval bar
  const evb=moveBadge(this);
  const endKey=st.end&&K.w&&K.b?{ws:K.w,bs:K.b,w:st.end.w,k:st.end.k}:null;
  /* One draw per position, not one per engine answer. The board is rebuilt whole on every render -
     64 squares and every piece - and the engine answers two or three times for one move: each rebuild
     threw away the running slide and put the piece down again, which is the twitch he sees on every
     move. Nothing a rectangle can catch, because the geometry is identical every time. The key is
     everything the drawing depends on, so a real change still redraws and a new line does not. */
  const drawKey=[this.fen,fl?1:0,this.lm?this.lm.from+this.lm.to:'',this.sel||'',st.check||'',tg?tg.size:-1,
    evb?evb.sq+'|'+evb.k:'',endKey?endKey.ws+endKey.bs+endKey.k+'|'+endKey.w:''].join('~');
  if(drawKey!==this._drawKey){
    drawBoard($(c.bd),{grid:gr,flip:fl,lm:this.lm,sel:this.sel,tg,check:st.check,badge:evb,end:endKey});
    this._drawKey=drawKey;
  }
  promoLayer($(c.bd),this.promo,fl,this);
  if(this.cp!=null)setEval($(c.wrap),st.end?(st.end.w==='d'?0:st.end.w==='w'?1e4:-1e4):this.cp,fl);
  if(anim&&this.lm)animMove($(c.bd),this.lm.from,this.lm.to,fl);
  const el=$(c.lines);if(!el)return;
  const mvs=this.hist.map((h,i)=>`<span class="btn sm mvi" style="pointer-events:none">${h.judge?bdg(h.judge.k,15):'<span class="dlgsp"></span>'}${fig(h.san,h.color,h.color==='w'?(Math.floor(i/2)+1)+'.':'')}${h.judge?`<span class="n ev" style="color:${CL[h.judge.k].c}">${evTxt(h.judge.cp)}</span>`:''}</span>`).join('');
  const ls=st.end?`<div><b>${st.end.k==='mate'?'#':'='}</b><span>${st.end.k==='mate'?L('كش مات','Checkmate'):st.end.k==='stale'?L('تعادل بالجمود','Stalemate'):L('تعادل','Draw')}</span></div>`:(!RT&&this.lines)?this.lines.map(l=>`<div><b>${evTxt(l.cp)}</b><span>${l.pv.map(x=>fig(x.san,x.color,x.num)).join(' ')}</span></div>`).join(''):'';
  el.innerHTML=`${RT?`<div class="exn">${L('تمرين','Exercise')} ${RT.k+1} <span class="of">/ ${RT.L.length}</span></div>`:''}<div class="lb">${this.note||''}</div>${c.noAct?'':`<div class="row act">${c.btns?c.btns(this):''}${this.lock?'':`<button class="btn sm ico" data-x="undo" title="${L('تراجع','Undo')}" aria-label="${L('تراجع','Undo')}">${ic('undo-2')}</button><button class="btn sm ico" data-x="redo" title="${L('إعادة','Redo')}" aria-label="${L('إعادة','Redo')}"${this.fut.length?'':' disabled'}><svg class="i" style="transform:scaleX(-1)"><use href="#i-undo-2"/></svg></button><button class="btn sm ico" data-x="reset" title="${L('من البداية','Reset')}" aria-label="${L('من البداية','Reset')}">${ic('rotate-ccw')}</button>`}</div>`}${mvs&&!c.noChips?`<div class="ch">${mvs}</div>`:''}<div class="ln"${ls?'':' hidden'}>${st.end?ls:this.status==='load'?`<div><span class="sp"></span> ${L('جارٍ التحليل…','Analyzing…')}</div>`:this.status==='err'?`<div class="err">${L('المحرك غير متاح','Engine unavailable')}</div>`:ls}</div>`
  // The strip under the board arrives once, when it first has something to show. Its updates - the
  // engine answering deeper two or three times for one move - must not re-run it, or the strip would
  // blink on every answer.
  const vis=!!ls;
  if(vis&&!this._lnVis){el.classList.remove('lnin');void /** @type {HTMLElement} */ (el).offsetWidth;el.classList.add('lnin')}
  this._lnVis=vis;
}
}
const EX=new Explorer({bd:'#bd1',wrap:'#bw1',lines:'#ln',flip:()=>flip,onMove:(m,x)=>RT?retryCheck(m):x.analyze(),btns:x=>`<button class="btn sm" data-x="back">${ic('house')} ${L('العودة إلى اللعبة','Back to game')}</button>${RT?((RT.verdict==='no'?`<button class="btn sm pri" data-x="again">${ic('rotate-ccw')} ${L('حاول مرة أخرى','Try again')}</button>`:RT.verdict==='yes'?`<button class="btn sm pri" data-x="next">${RT.k+1>=RT.L.length?L('تم','Done'):L('التالي','Next')}</button>`:'')+(RT.verdict?`<button class="btn sm" data-x="skip">${ic('chevron-right')} ${L('تخطّي','Skip')}</button>`:`<button class="btn sm" data-x="hint">${ic('lightbulb')} ${L('الحل','Solution')}</button><button class="btn sm" data-x="skip">${ic('chevron-right')} ${L('تخطّي','Skip')}</button>`)):''}`});
Object.defineProperty(EX,'on',{get(){return this._on===true},set(v){this._on=!!v;document.body.classList.toggle('x-on',!!v)}});
/* ---------- game view ---------- */
// null, not zero, when the analysis judged nothing for this side: the card says it does not know.
// A zero here is the same number gameAccuracy stopped writing, printed one layer up.
const accOf=c=>{const a=P.acc&&P.acc[c];return a==null||!isFinite(a)?null:Math.round(a*10)/10};
const nm=c=>c==='w'?(P.hd.White||L('الأبيض','White')):(P.hd.Black||L('الأسود','Black')),rtg=c=>c==='w'?P.hd.WhiteElo:P.hd.BlackElo;
// A player's name and the rating that belongs to it are one unit, the way a SAN is one unit. In an
// Arabic sentence they are two separate runs, and the bidi algorithm puts the isolated number in
// front of the name: "1771 thibault 1802". A bdi isolates the pair and takes its direction from the
// name, so a Latin name and an Arabic one both read name first, then rating.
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
/* The compact game screen: the board, the evaluation line and the transport row are one stack that
   has to end above the floating bottom bar, and the board is the only part of it that can give.
   The stylesheet sizes the board from the window height with a fixed reserve, which was right for
   the header's English height and wrong for the Arabic one: a second line pushed first/prev/next/
   last under the bar, where stepping through a game meant scrolling first. The reserve is measured
   here instead of assumed, so the whole transport row sits above the bar at rest in either
   language, and the board gives up whatever the difference costs. */
function fitCompact(){
 const v=$('#v-game'),bwEl=v?/** @type {HTMLElement} */ (v.querySelector('.bw')):null;
 if(!v||!bwEl||getComputedStyle(bwEl).display!=='flex')return;
 if(document.documentElement.clientWidth>760){v.style.removeProperty('--bw');return}
 const ctl=$('#ctl');
 if(ctl)shrinkBoardToBar(v,ctl)}
/* Take the overflow off the board, and nothing else. The size is measured at the stylesheet's own
   size first, so the answer depends on the window and not on the last answer, and it is read off
   the board itself: a custom property comes back as its declared text (a clamp() call), not as the
   pixels the browser resolved it to. */
function shrinkBoardToBar(v,ctl){
 const vh=document.documentElement.clientHeight,nv=$('#appnav'),nr=nv?nv.getBoundingClientRect():{top:0};
 // The bar floats 8px above the window edge, and the stack keeps the same 8px above the bar's top:
 // content is never closer to the bar than the bar is to the edge, so a header that grows takes the
 // room from the board rather than from that gap.
 const floor=nr.top>vh/2?nr.top-8:vh;
 v.style.removeProperty('--bw');
 const bd=v.querySelector('#bd1')||v,bsz=bd.getBoundingClientRect().width;
 const over=ctl.getBoundingClientRect().bottom-floor;
 if(over>0.5)v.style.setProperty('--bw',Math.max(200,Math.floor(bsz-over))+'px')}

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
 syncEvalCard();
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
  fitCompact();
  // The panel card and the dock share one bottom edge, whatever the window height.
  {const cardEl=$('#v-game .gm>.card'),ctl=$('#ctl');
   if(cardEl&&ctl){
    if(innerWidth<=860){cardEl.style.removeProperty('max-height')}
    else{const ct=cardEl.getBoundingClientRect(),cb=ctl.getBoundingClientRect();
     cardEl.style.maxHeight=Math.max(240,Math.round(cb.bottom-ct.top))+'px'}}};
  CLUI.fitBoard=fit;
  if(!CLUI.fitOn){CLUI.fitOn=1;addEventListener('resize',()=>{try{window.CLUI.fitBoard()}catch(e){}})}}
  fit();requestAnimationFrame(fit)}
 graph();chips();hl()}
function hl(){$$('#p-mv [data-i],#p-mis [data-i],#fl [data-i]').forEach(b=>b.classList.toggle('on',+b.dataset.i===cur));
 const bx=$('#p-mv'),on=bx&&bx.querySelector('button.on');if(on&&!bx.hidden){const o=on.offsetTop;if(o<bx.scrollTop||o+on.offsetHeight>bx.scrollTop+bx.clientHeight)bx.scrollTop=o-bx.clientHeight/2}}
/* The predicted-line strip is gone from the analysis page: a hint line and a row of chips above the
   verdict list, which he does not want there. The line itself (LN) is untouched - the board still
   draws its arrow from it - and #ln still belongs to the explorer, which is why it is cleared here
   rather than removed from the page. */
function chips(){const e=$('#ln');if(!e||EX.on)return;e.innerHTML=''}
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
  `<polyline fill="none" stroke="#75a53c" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" points="${pts.map(p=>p[0]+','+p[1]).join(' ')}"/>`+
  marks+
  // The dot sits on the curve, but at move 0 the curve starts at x=0 and half the dot hung
  // outside the plot as a stray red tick: it is held inside the box.
  `<circle cx="${Math.max(5,Math.min(595,now[0]))}" cy="${now[1]}" r="4.5" fill="#FF6961"/>`+
  (cur>0?`<text x="${now[0]}" y="${Math.max(12,now[1]-9)}" font-size="10" fill="#9AA89F" text-anchor="middle">${Math.ceil(cur/2)}</text>`:'')+
  `<line id="grhv" x1="0" x2="0" y1="0" y2="${H}" stroke="#75a53c" stroke-width="1" opacity=".55" vector-effect="non-scaling-stroke" style="display:none"/>`+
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
 const accTxt=c=>{const v=accOf(c);return stale||v==null?dash:v.toFixed(1)+'%'};
 const acc=['w','b'].map(c=>`<div><div class="num n">${accTxt(c)}</div><div class="sm">${esc(nm(c))} · ${L('الدقة','Accuracy')}</div></div>`).join('');
 // Every verdict the judge can produce, in the app's own order: a tally that leaves one out is a
 // row that does not add up to the number of moves the side played.
 // Each verdict carries the mark the move list and the move rows already use for it: the same
 // round badge, so the tally and the game say the same thing in the same language.
 // Both players, in the shape chess.com uses: a column per player carrying the avatar and the
 // accuracy, then one row per verdict with each player's count on its own side and the mark and
 // label between them. Counting one player's verdicts made the reader do the comparison in their
 // head, which is the one thing this table exists to save.
 const avOf=c=>(P&&P.meta&&P.meta.av&&P.meta.av[c])||null;
 const who=c=>`<div class="vp ${c}">${avatar(nm(c),avOf(c),1)}<span class="vpn"><b class="nm">${esc(nm(c))}</b><span class="sm n">${accTxt(c)}</span></span></div>`;
 // The row is the mark and the two counts, nothing else: the badge carries the verdict on its
 // own and the names only made the table wide and loud. The names are still there for a screen
 // reader, on the row, in the reader's language.
 // Each row is the mark and the two counts. No label text: the mark carries the verdict, and the
 // names are still on the row for a screen reader. The player who led the row keeps the bright
 // ink and the other drops to the secondary ink, which is a hierarchy and not missing data -
 // measured at 6.16:1 against the card's lightest end, against 13.99:1 for the bright one.
 const counts=`<div class="vhead">${who('w')}<span class="vlab"></span>${who('b')}</div>`
  +ORDER.map(k=>{const w=stale?dash:cnt('w',k),b=stale?dash:cnt('b',k);
    // A row is the mark and its two counts, nothing else. The verdict's name is still on the row
    // for a screen reader and in the tooltip, and it is said in full by the filter heading when the
    // row is clicked; the row itself does not print it.
    return `<div class="vline" data-cls="${k}" title="${esc(cln(k))} · ${L('اضغط للتصفية','click to filter')}" aria-label="${esc(cln(k))}"><span class="n cw${w>b?' lead':''}">${w}</span><span class="vmid">${bdg(k)}</span><span class="n cb${b>w?' lead':''}">${b}</span></div>`}).join('');
 const rows=stale?`<div class="ro"><div class="fx"><div class="sm">${L('لم يُقيَّم بعد.','Not rated yet.')}</div></div></div>`
  :(km.length?km.map(i=>{const r=R[i],sg=r.m.color==='w'?1:-1;
    const c1=(EV[i+1]&&EV[i+1][0]?EV[i+1][0].cp:0)*sg;
    return `<div class="ro k" data-i="${i+1}"><span class="bdx">${bdg(r.k)}</span><div class="fx"><div class="rl"><span class="n mvstr">${esc(pnum(i))} ${esc(r.m.san)}</span><span class="n ev" style="color:${CL[r.k].c}">${evTxt(c1)}</span><span class="sm lab">${why(i)[0]}</span></div></div><span class="cv">${chev()}</span></div>`}).join('')
   :`<div class="ro"><div class="fx"><div class="sm">${L('لا توجد أخطاء كبيرة، أداء نظيف.','No big mistakes — a clean game.')}</div></div></div>`);
 // The move you are on, said the way the design's evaluation card says it: the move, its
 // verdict, and the engine's own choice for that position. The card is built by evalCardHTML() and
 // refreshed on every step by syncEvalCard(): drawn once here it kept the position it was born on,
 // and a card that says "best move e4" while the reader stands on move five is a lie about the
 // board in front of him. Nothing is shown for a position the engine has no line for - the score
 // reads "–" rather than a zero borrowed from a search that never ran.
 const evalCard=evalCardHTML();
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
  `<div id="lnhost"></div><div id="ln"></div><div id="fl"></div>`;
 graph();flt();paintFilterFrame();
 // The accuracy figures arrive instead of appearing. Full only; Calm and Off leave them as they are.
 countUpAll($('#p-sum'),'.accrow .num, .num');
}

/* The card under the board, for the position on screen right now. */
function evalCardHTML(){
 const rr=cur?R[cur-1]:null;
 const ln=EV&&EV[cur]&&EV[cur][0]?EV[cur]:null;
 const cpNow=ln&&hasLine(ln)?ln[0].cp:null;
 const bst=ln&&ln[0].pv&&ln[0].pv[0]?sanOf(cur,ln[0].pv[0]):'';
 const known=!!rr&&rr.k!=='none';
 return `<div class="cd" id="evcard" style="display:flex;align-items:center;gap:14px;padding:14px 20px">`+
  (known?`<span style="width:30px;display:flex;justify-content:center;flex:none">${bdg(rr.k)}</span>`:'')+
  `<div class="fx"><div class="nm op">${cur?`${L('النقلة','Move')} <span class="n">${pnum(cur-1)}</span> <b class="n">${esc(P.moves[cur-1].san)}</b>`:L('تقييم الموضع','Position evaluation')}</div>`+
  `<div class="sm">${known?cln(rr.k):''}${bst?` · ${L('أفضل نقلة','best')} <b class="n" style="color:#F2F6F3"><bdi dir="ltr">${esc(bst)}</bdi></b>`:''}</div></div>`+
  `<div class="num n" style="font-size:26px">${cpNow==null?'–':evTxt(cpNow)}</div></div>`}
/* Called from board(), which runs on every step, so the card moves with the board. */
function syncEvalCard(){const e=$('#evcard');if(e&&P&&R&&EV)e.outerHTML=evalCardHTML()}
function flt(){const e=$('#fl');if(!e)return;if(!CF){e.innerHTML='';return}
 const Ls=R.map((r,i)=>[r,i]).filter(([r])=>r.k===CF.k&&(!CF.s||r.m.color===CF.s));
 // The list of one verdict's moves is a list, not a wall of cards: one row per move, the verdict's
 // mark, the move, and the loss. The alternative the engine preferred is on the row being looked at
 // and on hover, not printed under forty moves, which is what made every cell two lines tall and the
 // whole panel read as a grid of boxes.
 e.innerHTML=`<h3 style="margin-top:14px">${bdg(CF.k)}${cln(CF.k)} · ${Ls.length}</h3>`+(Ls.length?`<div class="gr">${Ls.map(([r,i])=>{
  const alt=r.best&&r.best!==r.m.uci?sanOf(i,r.best):'';
  return `<div class="ro k" data-i="${i+1}"${alt?` title="${esc(L('الأفضل','Best')+': '+alt)}"`:''}><span class="bdx">${bdg(r.k)}</span><div class="fx"><div class="rl"><span class="n mvstr">${fig(r.m.san,r.m.color,pnum(i))}</span>${alt&&cur===i+1?`<span class="sm lab">${L('الأفضل','Best')} ${esc(alt)}</span>`:''}</div></div><span class="n" style="color:${CL[r.k].c};font-weight:600">${r.loss>0?'−':''}${r.loss.toFixed(1)}</span>${chev()}</div>`}).join('')}</div>`:`<p class="mu">${L('لا توجد حركات من هذا النوع.','No moves of this type.')}</p>`);hl()}
// EV[].cp is already White-relative (the server reports every score from White's side), so the
// move list shows it as it is. Flipping it by the side to move made every Black move look like
// the opposite of the White move before it.
const cpWhite=i=>{const l=EV[i+1]&&EV[i+1][0];return l?l.cp:0};
function renderMoves(){
 // The design's moves tab: the evaluation of the position you are on, the engine that produced
 // it, then the move table with the current move lit.
 const ev=EV[cur]&&EV[cur][0]?EV[cur][0].cp:0;
 const l=EV[cur]&&EV[cur][0],best=l&&l.pv&&l.pv[0]?sanOf(cur,l.pv[0]):'';
 const cell=j=>{const r=R[j];if(!r)return `<div class="mc"></div>`;const ln=/** @type {any} */ (EV?.[j+1]?.[0]),evs=ln&&ln.pv&&ln.pv.length?evTxt(ln.cp):'';
  // Move, then its score, then the verdict mark. The mark keeps the auto margin the design gives it
  // so the marks still line up in a column; the score has to stay beside its move at every width,
  // which is why it is not pushed to the end of the cell with the mark.
  return `<div class="mc${cur===j+1?' cur':''}" data-i="${j+1}">${fig(r.m.san,r.m.color)}${evs?`<span class="ev">${evs}</span>`:''}${bdg(r.k)}</div>`};
 let rows='';
 for(let i=0;i<R.length;i+=2)rows+=`<div class="mv"><span class="mn0 n">${i/2+1}</span>${cell(i)}${cell(i+1)}</div>`;
 $('#p-mv').innerHTML=
  `<div class="cd" style="display:flex;align-items:center;gap:18px;padding:14px 20px"><div><div class="sm">${L('التقييم','Evaluation')}</div><div class="num n" style="font-size:34px">${evTxt(ev)}</div></div>`+
  `<div class="fx sm" style="line-height:1.7">${ENGT?esc(ENGT)+' · ':''}${L('عمق','depth')} <span class="n">${JUDGE_D||DEPTH}</span><br>${L('أفضل نقلة','Best move')}: <b class="n" style="color:#F2F6F3">${esc(best||'—')}</b></div></div>`+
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
   return `<div class="ro k" data-i="${i+1}"><span style="width:30px;display:flex;justify-content:center;flex:none">${bdg(r.k)}</span><div class="fx"><div class="nm op">${fig(m.san,m.color,pnum(i))}</div><div class="sm">${why(i)[0]}${r.best&&r.best!==m.uci?` · ${L('الأفضل','Best')} ${esc(sanOf(i,r.best))}`:''}</div></div><span class="n" style="color:${CL[r.k].c};font-weight:600">${r.loss>0?'−':''}${r.loss.toFixed(1)}</span><span class="cv">${chev()}</span></div>`}).join('')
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
 // The design's tools tab: the utilities as rows, then the destructive one on its own so it never
 // sits beside a button you meant to press. The training card that used to sit above them is gone:
 // training belongs where the mistakes are, and a card that only repeated that button made the tab
 // open on a call to action instead of on the tools the tab is named for.
 panelEl('tl').innerHTML=
  `<div class="gr">`+
  `<div class="ro k" data-act="explore"><div class="fx"><div class="nm">${L('جرّب نقلات مع تقييم المحرك',"Try moves with the engine's evaluation")}</div><div class="sm">${L('من الموضع الحالي على الرقعة','From the current position on the board')}</div></div><span class="cv">${chev()}</span></div>`+
  `<div class="ro k" data-act="tobd"><div class="fx"><div class="nm">${L('افتح في محرر الرقعة','Open in the board editor')}</div><div class="sm">${L('حرّك القطع أو جرّب مواضع','Move pieces or try positions')}</div></div><span class="cv">${chev()}</span></div>`+
  `<div class="ro k" data-act="cpgn"><div class="fx"><div class="nm">${L('انسخ PGN','Copy PGN')}</div><div class="sm">${L('اللعبة بنقلاتها','The game with its moves')}</div></div><span class="cv">${chev()}</span></div>`+
  `<div class="ro k" data-act="cfen"><div class="fx"><div class="nm">${L('انسخ FEN','Copy FEN')}</div><div class="sm">${L('الموضع الحالي على الرقعة','The position on the board')}</div></div><span class="cv">${chev()}</span></div></div>`+
  `<div class="gr"><div class="ro k" role="button" tabindex="0" data-del="${esc(P.id||'')}"><div class="fx"><div class="l">${L('احذف اللعبة','Delete the game')}</div><div class="sm">${L('تُحذف اللعبة وتحليلها من جهازك','The game and its analysis are removed from your device')}</div></div></div></div>`;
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
 ['sum','mv','mis','tl'].forEach(k=>{const p=panelEl(k);if(!p)return;p.hidden=(k!==n);p.style.display=(k===n?'':'none');
  // The panel arrives instead of appearing; the class comes off and goes back so every switch runs it,
  // and the panel is readable from its first frame.
  p.classList.remove('pin');if(k===n){void p.offsetWidth;p.classList.add('pin')}});if(n==='mv')hl()}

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
// The imported-games row is drawn for the width it is drawn at: wide, normal, and a compact tier that
// drops the moves column so the players' group has room. A window that crosses a tier has to draw the
// list again, or the row keeps columns that no longer fit and a name ends up in a column with no width
// at all. That is what happened at 420: the row was drawn at 1180 and then squeezed.
const impTier=()=>window.innerWidth>=1000?'wide':window.innerWidth<560?'compact':'normal';
let IMP_TIER=impTier();
window.addEventListener('resize',()=>{try{fitPage()}catch(e){}try{if(typeof VIEW!=='undefined'&&VIEW==='lib')renderLib()}catch(e){}
 const t=impTier();if(t!==IMP_TIER){IMP_TIER=t;try{if(IG.length)renderGames()}catch(e){/* the list stays as it was drawn */}}syncNavPill(true)});
/* retry */
function startRetry(list){if(!list.length){toast(L('لا توجد أخطاء للتمرّن عليها','No mistakes to train on'));return}setRetry({L:list,k:-1,verdict:null});nextRetry()}
function nextRetry(){RT.k++;RT.verdict=null;EX.lock=false;if(RT.k>=RT.L.length){setRetry(null);EX.on=false;EX.note='';board();toast(L('أكملت كل التمارين','All exercises done'));sfx('ok');return}
 const i=RT.L[RT.k],r=R[i];setCur(i);setViewRow(null);setFlip(r.m.color==='b');EX.start(P.fens[i]);
 EX.note=`<b>${esc(nm(r.m.color))} ${L('لعب','played')} ${fig(r.m.san,r.m.color)}</b> (${cln(r.k)}). ${L('اعثر على الحركة الأفضل!','Find the better move!')}`;EX.render()}
// How much the move on the board loses against the engine's own answer, in win% points. null when
// the search did not happen - cancelled, or the engine died - because that is not a verdict on the
// move, and judging it anyway told the reader their move "is not enough" on the strength of an
// answer that never came.
async function checkLoss(fen,sg,i){
 try{await ensureEngine();const A=await an(POOL[0],fen,Math.min(DEPTH,16),900);return wpf(EV[i][0].cp*sg)-wpf(A[0].cp*sg)}
 catch(e){return null}}
async function retryCheck(m){const rt=RT,i=RT.L[RT.k],r=R[i],u=m.from+m.to+(m.promotion||''),sg=r.m.color==='w'?1:-1,fen=EX.fen,tk=RT.k;
 let ok=u===r.best,loss=0;
 if(!ok){const prev=EX.note;EX.note=`<span class="sp"></span> ${L('يتم تقييم حركتك…','Checking your move…')}`;EX.render();
  const lost=await checkLoss(fen,sg,i);
  if(lost==null){if(RT===rt){EX.note=prev;EX.render()}return}
  loss=lost;ok=loss<5}
 if(!RT||RT.k!==tk)return;
 if(ok){sfx('ok');RT.verdict='yes';EX.lock=true;EX.note=`<b class="ok">${ic('check')} ${fig(m.san,m.color)} ${u===r.best?L('هي الأفضل!','is the best move!'):L('حركة جيدة','is a good move')}</b>`;EX.lines=null;EX.render()}
 else{sfx('bad');RT.verdict='no';EX.lock=true;EX.lines=null;EX.note=`<b class="err">${ic('x')} ${fig(m.san,m.color)} ${L('غير كافية','is not enough')} (−${loss.toFixed(0)}%).</b> <span class="mu">${L('حاول مرة أخرى من بداية الوضع.','Try again from the position.')}</span>`;EX.render()}}
function retryAgain(){if(!RT)return;const i=RT.L[RT.k],r=R[i];RT.verdict=null;EX.lock=false;EX.hist=[];EX.fen=EX.fen0;EX.lm=null;EX.sel=null;EX.lines=null;EX.cp=null;EX.status='';
 EX.note=`<b>${esc(nm(r.m.color))} ${L('لعب','played')} ${fig(r.m.san,r.m.color)}</b> (${cln(r.k)}). ${L('اعثر على الحركة الأفضل!','Find the better move!')}`;EX.render();EX.analyze()}
function retryHint(){const i=RT.L[RT.k];EX.note=`${ic('lightbulb')} ${L('الحل','Solution')}: ${fig(sanOf(i,R[i].best),R[i].m.color)}<br><span class="mu">${why(i)[0]}</span>`;EX.render()}
/* export */
function annotated(){const h=P.hd;let s='';for(const k in h)s+=`[${k} "${String(h[k]).replace(/"/g,"'")}"]\n`;s+='\n';const SY={brilliant:'!!',great:'!',inacc:'?!',mistake:'?',blunder:'??'};
 R.forEach((r,i)=>{if(i%2===0)s+=`${i/2+1}. `;const cp=(EV[i+1][0]||{}).cp||0;s+=r.m.san+(SY[r.k]||'')+` {[%eval ${Math.abs(cp)>=9000?(cp>0?'#':'#-')+(1e4-Math.abs(cp)):(cp/100).toFixed(2)}] ${cln(r.k)}${r.loss>=5?'. Best: '+sanOf(i,r.best):''}} `});return s+(h.Result||'*')}

/* ---------- analyze flow ---------- */
// Two independent 32-bit hashes, not one: a single djb2 value is 32 bits, and two different
// games that happen to share it overwrite each other in the library without a word. 64 bits
// makes that a rounding error instead of something that happens in a blitz session.
const hs=s=>{let a=5381,b=52711;for(const c of s){const k=c.charCodeAt(0);a=((a<<5)+a+k)|0;b=((b<<5)+b+k*31)|0}return(a>>>0).toString(36)+(b>>>0).toString(36)};
function mySide(){const n=[SET.me.c,SET.me.l].filter(Boolean).map(x=>x.toLowerCase()),w=String(P.hd.White||'').toLowerCase(),b=String(P.hd.Black||'').toLowerCase();return n.includes(w)?'w':n.includes(b)?'b':null}
/* The card is as tall as what it has to say, and the page below rides up once when it appears:
   a transition, not a jump, and never a card keeping the height of the block it replaced. */
/* The card arrives and leaves with a fade and a small lift, not by growing its own height: an
   animated height relaid the whole page under it on every frame, which is the jank this pass is
   about. Opacity and transform are the only two things that move. */
/* One place that sets how full the analysis bar is: the fill is scaled rather than resized, because
   a width that changes every frame relayouts the card it sits in. The origin follows the language,
   so the bar fills from the side the text starts on. */
function pbSet(pi,f){if(!pi)return;pi.style.transformOrigin=document.documentElement.dir==='rtl'?'right':'left';
 pi.style.transform='scaleX('+Math.max(0,Math.min(1,f||0)).toFixed(4)+')'}
function pbShow(){const pb=$('#pbw');if(!pb)return;pb.hidden=false;
 if(!pb.animate)return;
 pb.animate([{opacity:0,transform:'translateY(calc(var(--m-travel) * -1))'},{opacity:1,transform:'none'}],
  {duration:mMs('--m-slow'),easing:mTok('--m-move')})}
function pbHide(){const pb=$('#pbw');if(!pb)return;
 if(!pb.animate){pb.hidden=true;return}
 const a=pb.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(calc(var(--m-travel) * -1))'}],
  {duration:mMs('--m-base'),easing:mTok('--m-fade')});
 a.onfinish=()=>{pb.hidden=true}}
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
  pbSet(pi,tot?n/tot:0)};
 try{msg.innerHTML=`<span class="sp"></span> ${L('يتم تجهيز المحرك…','Starting engine…')}`;await ensureEngine();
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
  const mt=KIND==='native'?mainBudget(d,p.fens.length,GAME_CAP):0;
  prog(0,p.fens.length);
  let ev=await analyzeAll(p.fens,d,n=>{pbSet(pi,n/p.fens.length);prog(n,p.fens.length);ANST={n,tot:p.fens.length};syncHomeState()},tk,mt,p.moves);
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
const deeper=recheckDepth(d,KIND==='native');
  setGame(p);setEV(ev);evaluate();                      // provisional, used only to pick what to re-check
  const flagged=flagForDeep(p,ev,R);
  if(flagged.length){
   const t2=$('#ptitle'),m2=$('#pmeta');
   if(t2)t2.textContent=L('يتم التدقيق','Double-checking');
   JUDGE_D=deeper;
   ev=await verifyMoves(p,ev,deeper,flagged,tk,(n,tot)=>{
    if(m2)m2.textContent=L('نقلة '+n+' من '+tot,'move '+n+' of '+tot);
    pbSet(pi,n/tot)},recheckBudget(d,deeper,{flagged:flagged.length,cap:vCap(),native:KIND==='native',cores:CORES}),vCap());
   if(tk.stop)throw CANC()}
  setGame(p);P.pgn=txt;setEV(ev);evaluate();await saveGame(txt);msg.textContent='';OLDAN=false;openGameView()}
 catch(e){
  if(e.code==='aborted'){msg.className='mu';msg.textContent=L('أُلغي التحليل.','Analysis cancelled.')}
  else{msg.className='err';msg.textContent=L('حدث خطأ: ','Error: ')+desc(e)+(ERRS.length?' ['+ERRS.join(' | ')+']':'')}}
 finally{busy=false;ANST=null;$('#go').disabled=false;impLock(false);pbHide();pbSet(pi,0);document.body.classList.remove('analysing');if(ABORT===tk)ABORT=null;syncHomeState()}}
async function cancelAnalysis(){const tk=ABORT;if(!busy||!tk)return;tk.stop=true;
 const msg=$('#msg');msg.className='mu';msg.textContent=L('يتم إيقاف التحليل…','Stopping…');
 try{await api('/api/stop',{method:'POST',body:'{}'})}catch(e){}
 if(KIND!=='native'){WPEND.forEach(no=>{try{no(CANC())}catch(_){}});WPEND.clear();POOL.forEach(w=>{try{w.terminate&&w.terminate()}catch(_){}});POOL=[];KIND=''}}
$('#pstop').addEventListener('click',cancelAnalysis);
async function saveGame(txt){
 const rs=c=>R.filter(r=>r.m.color===c),pa=P.acc,acc=c=>(pa&&pa[c]!=null?pa[c]:null),cnt=c=>{const o={};rs(c).forEach(r=>o[r.k]=(o[r.k]||0)+1);return o},ph=c=>{const o=[0,0,0];R.forEach((r,i)=>{if(r.m.color===c&&r.loss>=10)o[i<20?0:i<60?1:2]++});return o};
 const h=P.hd,id=hs(P.moves.map(m=>m.uci).join(' ')+(h.Date||'')+(h.White||'')+(h.Black||''));
 // The open game has to know its own id: the Tools tab's delete row carries it, and without one the
 // row asked to delete the empty string, which is a press that can never do anything.
 P.id=id;
 // The country is part of the game, and it was being thrown away here: the import answer carries it,
 // the row drew a pawn for ever after, and nothing could ask for it again once the list was gone.
 const cc0=/** @type {any} */ ((P.meta&&P.meta)||{});
 await store.put({id,t:Date.now(),w:h.White||'',b:h.Black||'',we:h.WhiteElo||'',be:h.BlackElo||'',res:h.Result||'',date:h.Date||'',open:P.open||'',wc:(cc0.cc||{}).w||'',bc:(cc0.cc||{}).b||'',me:cc0.me||'',pgn:txt.trim(),d:DEPTH,meta:P.meta||{},
  v:4,ev:EV.map(l=>l.map(x=>({cp:x.cp,pv:x.pv.slice(0,6)}))),pm:EV.map(l=>l.played==null?null:l.played),S:{aw:acc('w'),ab:acc('b'),cw:cnt('w'),cb:cnt('b'),pw:ph('w'),pb:ph('b')}});renderRecent()}
/* ---------- the flags of rows stored before the country was kept ----------
   The save used to drop the country, so a library built before that fix has rows with no flag and no
   way to ask for one: the import list they came from is long gone. This asks the app's own server for
   the countries of the names those rows carry, remembers every answer - "no country" included - so
   the work finishes instead of repeating on every launch, and parks itself for ten minutes when the
   host answers 429, because a flag is decoration and must never spend the import's rate limit. */
const CC_PARK='cl.ccpark';
async function backfillCountries(){
 const gs=DB.games||[];if(!gs.length)return false;
 const cache=/** @type {Record<string,string>} */ (SET.cc||{});
 /** @type {{g:any,site:string,mw:boolean,mb:boolean}[]} */
 const rows=[];const want={c:new Set(),l:new Set()};
 for(const g of gs){
  const mw=g.wc===undefined,mb=g.bc===undefined;if(!mw&&!mb)continue;
  const site=String((g.meta&&g.meta.site)||'c')==='l'?'l':'c';
  const kw=`${site}:${String(g.w||'').toLowerCase()}`,kb=`${site}:${String(g.b||'').toLowerCase()}`;
  if(mw&&g.w&&!(kw in cache))want[site].add(String(g.w).toLowerCase());
  if(mb&&g.b&&!(kb in cache))want[site].add(String(g.b).toLowerCase());
  rows.push({g,site,mw,mb});
 }
 if(!rows.length)return false;
 let parked=0;try{parked=Number(localStorage.getItem(CC_PARK)||0)||0}catch(e){parked=0}
 let asked=false;
 for(const site of ['c','l']){
  for(let pass=0;pass<3;pass++){
   const names=[...want[site]].slice(0,24);if(!names.length||parked>Date.now())break;
   for(const n of names)want[site].delete(n);
   try{
    const j=await api(`/api/players?site=${site}&names=${encodeURIComponent(names.join(','))}`);
    const cs=(j&&j.countries)||{};
    for(const n of names)cache[`${site}:${n}`]=cs[n]||'';
    asked=true;
   }catch(e){
    const er=/** @type {any} */ (e);
    if(er.status===429||er.code==='rate_limited'){try{localStorage.setItem(CC_PARK,String(Date.now()+10*60*1000))}catch(x){/* private mode: the next launch simply tries again */}}
    break;
   }
  }
 }
 let changed=asked;
 for(const r of rows){
  if(r.mw&&(`${r.site}:${String(r.g.w||'').toLowerCase()}` in cache)){r.g.wc=cache[`${r.site}:${String(r.g.w||'').toLowerCase()}`]||'';changed=true}
  if(r.mb&&(`${r.site}:${String(r.g.b||'').toLowerCase()}` in cache)){r.g.bc=cache[`${r.site}:${String(r.g.b||'').toLowerCase()}`]||'';changed=true}
 }
 if(!changed)return false;
 if(asked)SET.cc=cache;
 store.set().catch(()=>{});
 if(VIEW==='lib')renderLib();
 return true;
}
/* ---------- the Game destination ----------
   The design's nav has a Game item, but a game here is a drill-down from the library, not a
   route of its own. So the item reopens the last game you opened, and while there is none it is
   marked disabled and says why rather than doing nothing. */
const lastGameId=()=>{try{return localStorage.getItem('cl.last')||''}catch(e){return ''}};
function syncNavGame(){const g=$('#navgame');if(!g)return;
 const id=lastGameId(),has=!!(id&&DB.games&&DB.games.find(x=>x.id===id));
 g.setAttribute('aria-disabled',has?'false':'true');
 g.title=has?L('افتح آخر لعبة فتحتها','Open the last game you opened'):L('افتح لعبة من المكتبة أولًا','Open a game from your library first')}
/* The pill that marks the destination you are on. It is one element and it is placed from the lit
   item's own box, measured against the nav's box, which is why it lands correctly in RTL, in LTR and
   in the bottom bar without a second code path. The move is a transform, so nothing reflows; the
   items themselves carry no fill, so the shape that leaves is the shape that arrives.
   `instant` is for the frames where the position changed without the user travelling: the first
   paint, a resize, a language flip. */
let PILLSET=false;
/* The verdict table is a filter, so the row you picked keeps its frame. It used to be painted only
   by the click that set it: every rebuild of the table - a step, a re-render, a language flip, coming
   back to the game screen - drew the rows without it and the frame vanished while the filter was
   still on. Painting it from the state (CF) instead of from the event is what keeps the two together. */
function paintFilterFrame(){$$('#p-sum .vrow .vline[data-cls]').forEach(r=>r.classList.toggle('on',!!CF&&r.dataset.cls===CF.k))}
function syncNavPill(instant){
 const nav=$('#appnav'),pill=nav&&nav.querySelector('.navpill');
 if(!nav||!pill)return;
 const on=nav.querySelector('[data-nav].on');
 if(!on){pill.style.opacity='0';return}
 const nr=nav.getBoundingClientRect(),r=on.getBoundingClientRect(),snap=!!instant||!PILLSET;
 // Below the sidebar breakpoint Settings lives in the title bar, so its bottom-bar item has no box:
 // there is nothing to sit on, and a pill collapsed to zero would be a dot in the corner.
 if(!r.width||!r.height){pill.style.opacity='0';PILLSET=true;return}
 if(snap)pill.classList.add('noanim');
 pill.style.opacity='1';
 pill.style.setProperty('--navpill-x',(r.left-nr.left)+'px');
 pill.style.setProperty('--navpill-y',(r.top-nr.top)+'px');
 pill.style.setProperty('--navpill-w',r.width+'px');
 pill.style.setProperty('--navpill-h',r.height+'px');
 pill.style.setProperty('--navpill-r',getComputedStyle(on).borderRadius);
 if(snap){void pill.offsetWidth;pill.classList.remove('noanim')}
 PILLSET=true;
}
function setLastGame(id){try{localStorage.setItem('cl.last',id)}catch(e){}syncNavGame()}
function openLastGame(){const id=lastGameId(),e=id&&DB.games&&DB.games.find(x=>x.id===id);
 if(!e){toast(L('افتح لعبة من المكتبة أولًا.','Open a game from your library first.'));return}
 openEntry(e.id)}
/* Opening a game clears the position, the line and the training state, but not the verdict filter
   when it is the same game you were already reading: leaving the game screen for Settings and coming
   back - which is what a language flip does - used to drop the filter and with it the frame around
   the row you had picked, so the table looked like it had forgotten what you chose. A different game
   still starts clean. */
let OPENEDGAME=null;
function openGameView(id){
 setCur(0);setViewRow(null);setLine(null);
 // A different game (or a fresh analysis, which passes nothing) starts with no filter; the same one
 // keeps the verdict you picked, and the frame around it.
 if(id!==OPENEDGAME)setConfirm(null);
 OPENEDGAME=id||null;
 EX.on=false;setRetry(null);EX.note='';const s=mySide();setMineSide(s||'both');setFlip(s==='b');setTabValue('sum');route('game');renderGameAll();mv(0)}
async function openEntry(id){const e=DB.games.find(x=>x.id===id);if(!e)return;
 setLastGame(id);
 // The library index carries no PGN and no evals, so a game's body is fetched the first time it
 // is opened and kept in memory after that.
 if(!e.pgn){try{const full=await api('/api/game?id='+encodeURIComponent(id));if(!full||!full.pgn)throw new Error('empty');Object.assign(e,full)}catch(x){
   // A game that is gone and a game whose file will not open are two different sentences: the first
   // is an empty row to remove, the second is a file on the disk that this library cannot read.
   const c=/** @type {any} */ (x).code;
   toast(c==='game_unreadable'?L('ملف هذه اللعبة موجود لكن المكتبة لا تستطيع فتحه — لم يُحذف شيء.','This game\'s file is there but the library cannot open it — nothing was removed.'):c==='game_mismatched'?L('ملف هذه اللعبة يحتوي لعبة أخرى.','The file for this game holds a different game.'):L('تعذّر جلب اللعبة','Could not load this game'));
   return}}
 try{setGame(parse(e.pgn));P.pgn=e.pgn;P.meta=e.meta||{};setEV(e.ev);if(e.pm)EV.forEach((l,i)=>{if(l&&e.pm[i]!=null)l.played=e.pm[i]});setDepth(e.d||DEPTH);evaluate();OLDAN=!(e.v>=4&&e.pm&&e.pm.some(x=>x!=null));openGameView(e.id)}catch(x){toast(L('هذه اللعبة لا تُفتح','This game cannot be opened'))}}
/* ---------- home: recent / library cards ---------- */
// Newest first, by the time it was saved, then by the game's own date. The store appends, so
// without this the card you just analysed lands at the bottom of the library.
/* A restored game can carry its accuracy as one number (older backups) or as the pair the card
 draws; reading e.S.aw straight threw on the first kind and took the whole library list with it.
 The reader is in stats.js, next to the figures that use it too. */
const cardAcc=CLStats.accuracyOf;
const RESBADGE={w:['✓','كسبت','Won'],l:['✕','خسرت','Lost'],d:['=','تعادل','Draw']};
/* #75a53c is --color-accent in tokens.css; an SVG stroke attribute cannot read a var(). */
const accColor=v=>v==null?'#9AA89F':(v>=80?'#75a53c':(v>=65?'#FF9F0A':'#FF453A'));
/* The design's "recent analyses" card: a 64px accuracy ring, the opponent, your accuracy, and
   the result. Every figure comes from the stored analysis, never from a placeholder. */
const entryCard=(e,del)=>{
 const a=cardAcc(e)||[],W=(e.w||'').toLowerCase(),B=(e.b||'').toLowerCase();
 const mine=(SET.me.c&&W===SET.me.c.toLowerCase())?'w':((SET.me.l&&B===SET.me.l.toLowerCase())?'b':(SET.me.c&&B===SET.me.c.toLowerCase()?'b':(SET.me.l&&W===SET.me.l.toLowerCase()?'w':null)));
 // With no username set, the side the library recorded when the game was saved is the only evidence
 // of whose game this is - the same rule the statistics screen uses. Without it every recent card
 // claimed White, and a game saved as Black showed the opponent's accuracy in its ring.
 const side=mine||(e.me==='b'?'b':'w'),pct=a[side==='w'?0:1],opp=side==='w'?e.b:e.w;
 let r='d';if(e.res==='1-0')r=side==='w'?'w':'l';else if(e.res==='0-1')r=side==='b'?'w':'l';
 const bd=RESBADGE[r],v=pct==null?null:Math.round(pct*10)/10,C=2*Math.PI*25.6,dash=(v==null?0:v/100*C).toFixed(1);
 const ring=`<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="25.6" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="7"/><circle cx="32" cy="32" r="25.6" fill="none" stroke="${accColor(v)}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${dash} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="14" font-weight="700" fill="#F2F6F3">${v==null?'—':Math.round(v)}</text></svg>`;
 // The ring carries the number and the line under the name says which game it was: the card used
 // to repeat "Your accuracy" and the same percentage a second time, an inch under the first.
 const dt=fmtDate(e.date,true);
 const sub=[side==='w'?L('بالأبيض','as White'):L('بالأسود','as Black'),dt].filter(Boolean).join(' · ');
 return `<div class="cd acc-card${del?' hasdel':''}"><button type="button" class="acc-open" data-open="${esc(e.id)}">${ring}<span class="fx"><span class="nm">${esc(opp||'?')}</span><span class="sm">${esc(sub)}</span></span><span class="rs ${esc(r)}">${bd[0]} ${L(bd[1],bd[2])}</span></button>${del?`<button type="button" class="btn sm ic acc-del" data-del="${esc(e.id)}" title="${L('حذف','Delete')}">${ic('trash-2')}</button>`:''}</div>`};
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
  g.innerHTML=`<div class="cd st-card"><div class="st-in st-left"><div class="tl">${head}</div><div class="st-bar"><i style="--p:${(pc/100).toFixed(3)}"></i></div><div class="sm">${L('عمق','Depth')} <span class="n">${DEPTH}</span></div><div class="sm st-gap">${L('يمكنك تصفّح النقلات المكتملة الآن.','You can look through the moves that are done so far.')}</div><button type="button" class="bt" id="ststop">${L('إيقاف التحليل','Stop the analysis')}</button></div></div>`;return}
 if(IG.length){renderGames();return}
 renderImportHint()}
function renderImportHint(){const g=$('#gl');if(!g||IG.length||busy)return;
 // Saved analyses are the screen's content: with any in the library the "nothing analyzed yet"
 // card is a lie, so it is only drawn when the library really is empty.
 if(DB.games&&DB.games.length){if(g.querySelector('.st-card'))g.innerHTML='';return}
 g.innerHTML=stateEmpty(L('لم تحلّل أي لعبة بعد','Nothing analyzed yet'),
  L('استورد ألعابك من Chess.com أو Lichess، أو الصق PGN، وسيظهر تحليلها هنا.','Pull your games from Chess.com or Lichess, or paste a PGN, and the analysis shows up here.'),
  `<button type="button" class="bt pb" id="stgo">${L('استورد ألعابك','Import your games')}</button>`)}
function renderRecent(){const a=DB.games.slice().sort(byNewest).slice(0,6),w=$('#recent'),bx=w&&w.parentElement;
 if(w)w.innerHTML=a.length?a.map(e=>entryCard(e)).join(''):'';
 if(bx)bx.hidden=!a.length;
 if(!a.length)renderImportHint();setTimeout(()=>{try{fitPage()}catch(e){}},60);
}
// The 4.0.0 header carries its own game count. It used to be read once from a selector that
// matches nothing, so it said "0 games" above six rows and never moved after an import.
function renderMe(){const p=SET.prof&&(SET.prof.c||SET.prof.l),el=$('#me');if(!p){el.hidden=true;return}el.hidden=false;el.innerHTML=avatar(p.name,p.avatar)+`<span>${esc(p.name)}</span>`}
/* ---------- board editor ---------- */
const BV={mode:'edit',grid:fenGrid(START),turn:'w',ep:'-',pal:null,palC:'b',flip:false,sel:null,err:'',hist:/** @type {any[]} */ ([]),fut:/** @type {any[]} */ ([])};
// Play mode draws the FEN box and the undo/redo buttons once, when the screen is built, so both
// went stale the moment a move was played: the box still showed the position the mode started
// from, and Undo stayed disabled with a move in the history. The explorer reports every change
// to the position, and these three lines are what keeps the panel telling the truth.
const ebSync=x=>{const f=$('#fen');if(f)f.value=x.fen;const u=$('#bpanel [data-b="undo"]'),r=$('#bpanel [data-b="redo"]');if(u)u.disabled=!(x.hist||[]).length;if(r)r.disabled=!(x.fut||[]).length};
const EB=new Explorer({bd:'#bd2',wrap:'#bw2',lines:'#ln2',noAct:true,noChips:true,flip:()=>BV.flip,sync:ebSync,btns:x=>`<button class="btn sm" data-b="edit">${ic('eraser')} ${L('تعديل الوضع','Edit position')}</button>`});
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
 BV.grid=Object.assign({},st.g);BV.turn=st.t;BV.ep=st.e;BV.sel=null;BV.err='';renderBoard()}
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
 const tools=`<button type="button" class="bt ib" data-b="undo" title="${L('تراجع','Undo')}" aria-label="${L('تراجع','Undo')}"${canU?'':' disabled'}>${ic('undo-2')}</button><button type="button" class="bt ib" data-b="redo" title="${L('إعادة','Redo')}" aria-label="${L('إعادة','Redo')}"${canR?'':' disabled'}><svg class="i" style="transform:scaleX(-1)"><use href="#i-undo-2"/></svg></button>`;
 const turnRow=`<div class="gr"><div class="ro"><span class="fx">${L('الدور على','Turn')}</span><div class="sg"><button type="button" data-turn="w"${BV.turn==='w'?' class="s"':''}>${L('الأبيض','White')}</button><button type="button" data-turn="b"${BV.turn==='b'?' class="s"':''}>${L('الأسود','Black')}</button></div></div></div>`;
 // Three buttons, not three rows of text: as .ro rows they read as labels for something else.
 const edRows=`<div class="edacts"><button type="button" class="bt" data-b="start">${ic('rotate-ccw')} ${L('الوضع الابتدائي','Starting position')}</button><button type="button" class="bt" data-b="empty">${ic('grid-2x2')} ${L('رقعة فارغة','Empty board')}</button><button type="button" class="bt" data-b="flip">${ic('arrow-up-down')} ${L('اقلب الرقعة','Flip board')}</button><div class="edtrow"><div class="edtools">${tools}</div></div></div>`;
 const fenRow=`<div class="fenblk"><div class="cd"><div class="hd fenlab">FEN</div><textarea class="in edfen" id="fen" dir="ltr" spellcheck="false" aria-label="FEN"${ed?'':' readonly'}>${esc(ed?gridFen(BV.grid,BV.turn,BV.ep):EB.fen)}</textarea><div class="edbtns"><button type="button" class="bt fx" data-b="cfen">${L('نسخ','Copy')}</button><button type="button" class="bt fx" data-b="fen"${ed?'':' disabled'}>${L('حمّل FEN','Load FEN')}</button></div></div></div>`;
 // The analysis is what this screen is for, so it is the primary action; playing against the
 // engine is the same view with the engine answering your moves, and it sits beside it.
 const foot=ed
  ? `<div class="edfoot"><button type="button" class="bt pb edgo" data-b="an">${ic('chart-column')} ${L('حلّل هذا الوضع','Analyse this position')}</button>`+
    `<button type="button" class="bt edgo" data-b="go">${ic('flask-conical')} ${L('جرّب نقلات مع تقييم المحرك',"Try moves with the engine's evaluation")}</button></div>`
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
/* "Analyse this position" and "Try moves with the engine's evaluation" are the same board with the
   engine on it; what differs is what the panel says the reader is doing. The analysis is the default
   because it is what the screen is for. The second button used to promise an opponent the app does
   not have: the engine evaluates the moves you play, it never plays one back. */
function bdAnalyse(){const fen=gridFen(BV.grid,BV.turn,BV.ep),e=gridErr(BV.grid,BV.turn);
 if(e||!new Chess().validate_fen(fen).valid){BV.err=e||L('الوضع غير صالح.','Invalid position.');renderBoard();return}
 BV.err='';BV.mode='play';EB.on=true;EB.note=L('يحلّل المحرك هذا الوضع ويعرض أفضل الخطوط. العب نقلة لترى ما بعدها.','The engine evaluates this position and shows the best lines. Play a move to see what follows.');EB.start(fen);renderBoard()}
function bdGo(){const fen=gridFen(BV.grid,BV.turn,BV.ep),e=gridErr(BV.grid,BV.turn);
 if(e||!new Chess().validate_fen(fen).valid){BV.err=e||L('الوضع غير صالح.','Invalid position.');renderBoard();return}
 BV.err='';BV.mode='play';EB.on=true;
 // A position that is already over says so at once: he pasted a mated position and the board sat
 // there looking playable.
 const e0=boardStatus(fen).end||null;
 EB.note=e0?endText(e0):L('جرّب نقلاتك ويقيّم المحرك كل وضع.','Try your moves; the engine evaluates each position.');
 EB.endNote=!!e0;EB.start(fen);renderBoard()}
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
  syncNavPill();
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
 if(tr){const sp=/** @type {HTMLElement} */ (e.target).closest('.cw,.cb'),k=tr.dataset.cls,s=sp?(sp.classList.contains('cw')?'w':'b'):null;setConfirm(CF&&CF.k===k&&CF.s===s?null:{k,s});paintFilterFrame();flt();return}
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
 /* [data-del] belongs in this list: the Tools tab's delete row is a div, so the press was dropped
   before anything could read it - the button looked dead on every screen that draws that row. */
 const b=/** @type {HTMLElement} */ (e.target).closest('button,a[data-nav],[data-set],[role="button"],[data-i],[data-act],[data-del],[data-ms],[data-open-card]');if(!b)return;if(b.tagName==='A')e.preventDefault();const d=b.dataset;
 if(d.nav==='game'){openLastGame();return}
 if(d.nav){route(d.nav);return}
 if(d.act==='retryeng'){setEngineNote(L('تجري إعادة محاولة تشغيل المحرك…','Trying the desktop engine again…'),false);POOL=[];KIND='';ensureEngine().then(()=>{if(KIND!=='native'){setEngineNote(NATIVE_WHY||'',true);return}fillDepth();setEngineNote('',false);toast(L('المحرك يعمل','Desktop engine is running'))}).catch(e=>setEngineNote(L('لا يزال تعذّر تشغيله (','Still not starting (')+desc(e)+')',true));return}
 if(d.sync){refreshAcct(d.sync,true);toast(L('يتم التحديث…','Refreshing…'));return}

 // The mistakes tab's player filter. It was drawn and it was wired to nothing: pressing a side moved
 // no state, so the list never changed. The state lives in the store, so the press answers there.
 if(d.ms){setMineSide(d.ms==='b'?'b':d.ms==='w'?'w':'both');renderMis();return}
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
 if(d.s&&b.parentNode.id==='isite'){$$('#isite [data-s]').forEach(x=>{const on=x===b;x.classList.toggle('on',on);x.setAttribute('aria-selected',String(on))});
  setSite(d.s);$('#iuser').value=SET.me[ISITE]||'';
  // The switch answers: the list it is about to replace fades and lifts, then the new one is written in.
  // Nothing waits on the animation - it runs on the way out, not in front of him.
  const gl=$('#gl');gl.classList.add('impfade'); //120ms is --m-fast, the fade's own length
  setTimeout(()=>{gl.innerHTML='';$('#iprof').innerHTML='';renderImportHint();gl.classList.remove('impfade')},120);return}
 if(d.open){openEntry(d.open);return}
 if(d.openCard){openEntry(d.openCard);return}
 if(d.del){dlgDelete(d.del);return}
 if(d.gurl!==undefined){
  // The row carries the game's own url, not its position: the list on screen is a filtered slice, so
  // a position read against IG picked whatever game sat at that index in the full import - with a
  // search active, a different game from the one the reader pressed.
  const g=rowGame(IG,d.gurl);if(!g)return;
  $('#pgn').value=g.pgn;analyzeText(g.pgn,{av:{w:g.w.a,b:g.b.a},cc:{w:g.w.c||'',b:g.b.c||''},me:g.me||'',tc:g.tc,url:g.url,site:ISITE});return}
 if(d.i!==undefined&&!b.dataset.act){mv(+d.i);return}
 if(d.var!==undefined){const k=+d.var;setViewRow(k&&LN?{...LN,k}:null);board();return}
 if(d.x){const X=b.closest('#ln2')?EB:EX;if(d.x==='undo')X.undo();else if(d.x==='redo')X.redo();else if(d.x==='reset'){X.reset(X.fen0);X.render();X.analyze()}else if(d.x==='back'){EX.on=false;setRetry(null);EX.note='';board()}else if(d.x==='again')retryAgain();else if(d.x==='next')nextRetry();else if(d.x==='hint')retryHint();else if(d.x==='skip')nextRetry();return}
 if(d.act){const a=d.act;
  if(a==='rejudge'){if(P&&P.pgn)analyzeText(P.pgn,P.meta||{});else toast(L('لا يوجد PGN محفوظ','No saved PGN'));return}
  // The statistics empty state points at the username field, so the click goes there rather than
  // leaving the reader to find it: it is the one thing that turns those games into their figures.
  // When a name is already set and still matches none of the saved games, the screen has no field
  // of its own, and the field the label promises is the one in Settings. Going there is the same
  // click doing what it says; returning without it left the button dead in that state.
  if(a==='myusername'){const u=$('#stuser');if(u){u.focus();u.scrollIntoView({block:'center',behavior:'smooth'});return}
   route('set');const f=$('#sme-c');if(f){f.focus();f.scrollIntoView({block:'center',behavior:'smooth'})}return}
  if(a==='new'){route('home')}else if(a==='train')startRetry(misList());else if(a==='retry1')startRetry([+d.i]);
  else if(a==='explore')startExplore();else if(a==='trainw')startRetry(R.map((r,i)=>i).filter(i=>R[i].loss>=10&&R[i].m.color==='w'));else if(a==='trainb')startRetry(R.map((r,i)=>i).filter(i=>R[i].loss>=10&&R[i].m.color==='b'));
  else if(a==='cpgn')copyTxt(annotated());else if(a==='cfen')copyTxt(curFen());
  // The row is called "Open in the board editor", and it used to open the position in play mode:
  // the explorer was started and the palette stayed hidden, so the one thing the row promises
  // was the one thing missing. It opens the position for editing now, which is what it says.
  else if(a==='tobd'){const f=curFen();bdSnap();BV.grid=fenGrid(f);BV.turn=f.split(' ')[1];BV.ep=f.split(' ')[3]||'-';BV.mode='edit';EB.on=false;EB.note='';BV.err='';BV.sel=null;BV.pal=null;BV.fut=[];route('board')}
  return}
 if(d.a){if(!P||!R)return;const a=d.a;if(a==='s')mv(0);else if(a==='p')mv(cur-1);else if(a==='n')mv(cur+1);else if(a==='e')mv(1e9);else if(a==='f'){setFlip(!flip);board()}
  return}
 if(d.b){const a=d.b;
  if(a==='undo'){if(BV.mode==='play')EB.undo();else bdUndo(true)}
  else if(a==='redo'){if(BV.mode==='play')EB.redo();else bdUndo(false)}
  else if(a==='flip'){BV.flip=!BV.flip;renderBoard()}else if(a==='snd'){SET.snd=!SET.snd;store.set().catch(()=>{});renderBoard()}
  else if(a==='start'){bdSnap();BV.grid=fenGrid(START);BV.turn='w';BV.ep='-';BV.mode='edit';BV.err='';BV.sel=null;EB.on=false;renderBoard()}
  else if(a==='empty'){bdSnap();BV.grid={};BV.turn='w';BV.ep='-';BV.mode='edit';BV.err='';BV.sel=null;BV.pal=null;EB.on=false;renderBoard()}
  else if(a==='edit'){BV.grid=fenGrid(EB.fen);BV.turn=EB.fen.split(' ')[1];BV.ep=EB.fen.split(' ')[3]||'-';BV.mode='edit';EB.sel=null;EB.on=false;BV.fut=[];renderBoard()}
  else if(a==='go')bdGo();else if(a==='an')bdAnalyse();else if(a==='cfen')copyTxt(($('#fen').value||'').trim()||EB.fen);
  else if(a==='fen'){const f=($('#fen').value||'').trim(),v=new Chess().validate_fen(f);if(v.valid){bdSnap();BV.grid=fenGrid(f);BV.turn=f.split(' ')[1]||'w';BV.ep=f.split(' ')[3]||'-';BV.err=gridErr(BV.grid,BV.turn)}else BV.err=L('ملف FEN غير صالح.','Invalid FEN.');renderBoard()}
  return}
 if(d.palc!==undefined){if(isPalDragging())return;BV.palC=d.palc==='w'?'w':'b';
  // A piece of the other colour selected from the old palette follows the switch.
  if(BV.pal&&BV.pal!=='x'&&BV.pal[0]!==BV.palC)BV.pal=BV.palC+BV.pal[1];
  renderBoard();return}
 if(d.pal!==undefined){if(isPalDragging())return;BV.pal=d.pal||null;BV.sel=null;renderBoard();return}
 if(d.turn){BV.turn=d.turn;renderBoard();return}
 if(d.set){const[k,v]=d.set.split(':');
  if(k==='lang'){SET.lang=v;applyLang()}
  // R3's other half: the same two requests the import makes, through the server's own net layer, so
  // "can this machine reach them" is answered by the app rather than by a browser on the side.
  // `return` matters: without it the handler falls through to store.set() and renderSet(), which
  // rewrites the About card and puts a fresh hidden #ktout back - the list was drawn and then
  // thrown away, which is what made this look broken twice.
  else if(k==='keytest'){if(VIEW==='set')drawKeyLog();return}
  else if(k==='netcheck'){runNetcheck(/** @type {HTMLButtonElement} */ (d));return}
  /* These two answer in place. The card used to be rebuilt on the click, so the element that carried
     the transition was thrown away and replaced by one born in its final state: the switch snapped and
     the swatch ring jumped, although both had transitions all along. Toggling the class on the element
     that is on screen is what lets the transition run. */
  else if(k==='board'){SET.board=v;$$('#v-set .bsw').forEach(x=>x.classList.toggle('on',x.dataset.set==='board:'+v));if(P&&R&&VIEW==='game')board();else render();store.set().catch(()=>{});return}
  else if(k==='engprof'){
   // The profile the server reads on the next engine boot. Answered in place, then saved: the switch
   // is the only thing on screen that has to agree with the reader's click.
   SET.engineProfile=v==='max'?'max':'balanced';b.classList.toggle('on',SET.engineProfile==='max');
   b.setAttribute('aria-checked',String(SET.engineProfile==='max'));/** @type {HTMLElement} */ (b).dataset.set='engprof:'+(SET.engineProfile==='max'?'balanced':'max');
   store.set().catch(()=>{});return}
  else if(k==='snd'){SET.snd=v==='1';b.classList.toggle('on',SET.snd);b.setAttribute('aria-checked',String(SET.snd));b.dataset.set='snd:'+(SET.snd?0:1);store.set().catch(()=>{});return}
  else if(k==='di'){SET.di=Math.max(0,Math.min(+v,depths().length-1));SET.diChosen=true;const sel=$('#dp');if(sel)sel.selectedIndex=SET.di;store.set().catch(()=>{});fillDepth();renderSet();return}
  // The switch is saved first: the server reads it when it builds the pool, and /api/info then
  // reports the threads and hash the pool really asked for, so the line above stays true.
  else if(k==='light'){
   // The switch answers in place, like the move-sounds one. This branch used to save first and rebuild
   // the card when the engine came back, so the element that carries the transition was thrown away and
   // replaced by one born in its final state: the knob jumped instead of sliding, while the switch one
   // row above it moved. The rebuild still happens - the engine line under it has to say the new
   // thread count - but by then the class is already on the element the reader is looking at.
   SET.light=v==='1';b.classList.toggle('on',SET.light);b.setAttribute('aria-checked',String(SET.light));b.dataset.set='light:'+(SET.light?0:1);
   // The rebuild waits for the knob to finish. When the engine is already up it answers in a few
   // milliseconds, and the card was redrawn on top of a switch that had moved 4px of its 16: the
   // reader saw a jump, not a slide. 220ms is the slow step, longer than the 160 the knob takes.
   const t0=Date.now();
   store.set().then(()=>{POOL=[];KIND='';ENGT='';return ensureEngine()})
    .then(()=>{setTimeout(()=>{fillDepth();renderSet()},Math.max(0,220-(Date.now()-t0)))}
    ).catch(()=>setTimeout(renderSet,220));return}
  else if(k==='acc'){SET.me.c=($('#sme-c').value||'').trim().toLowerCase();SET.me.l=($('#sme-l').value||'').trim().toLowerCase();toast(L('تم الحفظ','Saved'))}
  else if(k==='restore'){$('#rfile').click();return}
  else if(k==='depthdlg'){dlgDepth();return}
  else if(k==='export'){exportBackup();return}
  else if(k==='wipe'){dlgWipe();return}
  store.set().catch(()=>{});if(k!=='lang')renderSet();return}
 if(b.id==='igo'){doImport();return}
 if(b.id==='go'){analyzeText($('#pgn').value);return}
 if(b.id==='imore'){doImport(true);return}
 if(/** @type {any} */ (b).dataset.impretry){doImport(true);return}
 if(d.impfold){
  // The fold answers on the element that is on screen. Redrawing the list here replaced the heading
  // and its chevron with fresh ones, so the chevron's 160ms turn never ran: it appeared already
  // turned. Toggling the list's own hidden attribute lets the turn happen, and the rows arrive with
  // the same rise a view does when it opens again.
  IMPST.fold=!IMPST.fold;
  const gr=/** @type {HTMLElement|null} */ (document.querySelector('#gl .gr'));
  if(gr){gr.hidden=IMPST.fold;
   if(!IMPST.fold){gr.classList.remove('impswap');void gr.offsetWidth;gr.classList.add('impswap')}}
  const hd=document.querySelector('#gl .accthd');if(hd)hd.setAttribute('aria-expanded',String(!IMPST.fold));
  return}
 if(b.id==='pup'){dlgPaste();return}
 // Saved, not awaited: the save reports its own failure with a toast, so a caller that has nothing
 // to do about it must not turn that into an unhandled rejection in the console.
 if(b.dataset&&b.dataset.lang){SET.lang=b.dataset.lang;store.set().catch(()=>{});applyLang()}
});
// The two requests the Connection check makes, in one place so the click handler stays flat.
function runNetcheck(btn){
 const out=$('#netchkout'),txt=$('#netchktxt');
 if(!out||!txt)return;
 out.hidden=false;txt.textContent=L('جارٍ الفحص…','Checking…');btn.disabled=true;
 api('/api/netcheck').then(r=>{
  txt.textContent=['chesscom','lichess'].map(h=>h+' '+(r&&r[h]&&r[h].ok?'OK':'FAILED'+(r[h]&&r[h].code?' ('+r[h].code+')':''))).join(' · ');
 }).catch(err=>{txt.textContent=L('تعذّر الفحص','The check could not run')+' ('+(err&&err.code||'')+')'}).finally(()=>{btn.disabled=false});
}

// Keyboard path for the segmented controls: the selected option is the one tab reaches, Enter or Space
// picks it, and the arrows walk the group the way a radio group does. The group is direction:ltr, so
// right is always the next option whichever way the page runs.
/* JS-driven motion reads the same tokens the stylesheets use. A WAAPI animation that disagrees with
   the transition beside it by 80ms is the "two speeds" this pass exists to remove. */
function mTok(n){return getComputedStyle(document.documentElement).getPropertyValue(n).trim()}
const mMs=n=>parseFloat(mTok(n))||0;
// The switch is the operating system's, not ours: there is no setting in the app for this, and a
// preference stored by an older build is dropped on load rather than obeyed. When the machine asks
// for less motion the attribute goes to "reduced", which is what the CSS rules keyed on "full" and
// the piece slide and the count-up all read, and the tokens are set on the root element so every
// transition that reads them becomes instant in the same frame. The two loops are slowed rather than
// stopped: a spinner is the only thing saying the engine is working, and a spinner at 1ms is a
// flicker, not a calmer spinner.
const REDUCED={'--m-fast':'1ms','--m-base':'1ms','--m-slow':'1ms','--m-travel':'0px','--m-lift':'0px','--m-stagger':'0ms','--m-spin':'2s','--m-shimmer':'2s'};
function applyMotion(){
 const q=window.matchMedia('(prefers-reduced-motion: reduce)'),root=document.documentElement;
 const tokens=on=>Object.keys(REDUCED).forEach(k=>{if(on)root.style.setProperty(k,REDUCED[k]);else root.style.removeProperty(k)});
 const set=()=>{root.dataset.motion=q.matches?'reduced':'full';tokens(q.matches)};
 set();if(q.addEventListener)q.addEventListener('change',set);
 const st=/** @type {any} */ (SET);delete st.motion}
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
 if(t.id==='vol'){SET.vol=+t.value;t.style.setProperty('--volp',(SET.vol*100)+'%');const pv=$('#volpct');if(pv)pv.textContent=Math.round(SET.vol*100)+'%';clearTimeout(VOLT);VOLT=setTimeout(()=>{store.set().catch(()=>{});sfx('move')},250)}
 else if(t.id==='lsrch'){clearTimeout(SRCHT);SRCHT=setTimeout(renderLib,120)}});
// The depth dialog sets the index and dispatches this event, so this one listener is the single
// path a level is chosen by. It marks the level as the user's: without that, the engine finishing
// its boot a second later would resolve the machine's default over the top of the choice.
$('#dp').addEventListener('change',e=>{SET.di=/** @type {HTMLSelectElement} */ (e.target).selectedIndex;SET.diChosen=true;store.set().catch(()=>{});syncDD()});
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
function impLock(b){const u=$('#pup');if(u)u.disabled=b;document.querySelectorAll('[data-gurl]').forEach(x=>x.disabled=b)}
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
/* What each shortcut does. The keys themselves live in app/js/input/shortcuts.js, which is also what
   Settings renders, so this map only answers "when this one fires, what happens". */
const KEYRUN={
 prev:()=>mv(cur-1),
 next:()=>mv(cur+1),
 first:()=>mv(0),
 last:()=>mv(1e9),
 flip:()=>{if(VIEW==='board'){BV.flip=!BV.flip;renderBoard();return}const fb=flipBtn();if(fb)fb.click()},
 // #pup is disabled while the import lock is on - a fresh start, or the engine still booting - and a
 // synthetic click on a disabled button is swallowed, so the shortcut did nothing at all. The dialog
 // is opened directly instead; the lock is the dialog's own business.
 open:()=>dlgPaste(),
 paste:()=>{},   // handled by the paste event; listed so Settings can document it
 // route() draws the screen, so focusing on the next line reached an input that was not in the
 // document yet and the caret went nowhere. The focus waits for the frame the render commits in, and
 // tries once more after it in case the list is still being built.
 find:()=>{if(VIEW!=='lib')route('lib');
  const grab=()=>{const s=$('#lsrch');if(s&&s.offsetParent!==null){s.focus();s.select();return true}return false};
  requestAnimationFrame(()=>{if(!grab())setTimeout(grab,80)})},
 cancel:()=>{if(busy&&ABORT){cancelAnalysis();return}if(EX.on&&!RT){EX.on=false;EX.note='';board()}}
};
// The key tester in Settings -> About reads this: what was pressed, what the app made of it, and why
// it did nothing if it did nothing. A Windows-only failure is then one screenshot, not a guess.
const KEYLOG=[];
function noteKey(e,outcome){
 KEYLOG.push({key:e.key,code:e.code||'',target:(e.target&&(e.target.id||e.target.tagName))||'',outcome});
 if(KEYLOG.length>5)KEYLOG.shift();
 if(VIEW==='set'&&$('#ktout'))drawKeyLog();
}
document.addEventListener('keydown',e=>{
 const hit=shortcutFor(e);
 if(!hit){noteKey(e,'no shortcut');return}
 // Esc is the one key that acts while typing, and what it does there is leave the field.
 if(hit.id==='cancel'&&typing(e)){noteKey(e,'typing');e.target.blur();return}
 if(typing(e)&&!hit.mod){noteKey(e,'typing');return}
 // F belongs to whichever board is on screen: the free board is a board too, and it even shows the
 // F hint beside its own flip button, so the key was documented there and did nothing there.
 if(hit.when==='game'&&!(VIEW==='game'&&R)&&!(hit.id==='flip'&&VIEW==='board')){noteKey(e,'no game');return}
 // Ctrl+V belongs to the browser. The paste event is that key's default action, so cancelling the
 // keydown cancels the paste itself - and this handler cancelled it, on the way to a KEYRUN entry
 // that does nothing ("handled by the paste event", which then never fired). The documented Ctrl+V
 // did nothing in the PGN box and nothing anywhere else; the paste listener below is the one that
 // reads it, so the key is noted and left alone.
 if(hit.id==='paste'){noteKey(e,'browser paste');return}
 e.preventDefault();noteKey(e,'handled');
 (KEYRUN[hit.id]||(()=>{}))(e);
});
function drawKeyLog(){const o=$('#ktout');if(!o)return;
 // Drawing the list is the whole point of the box, so it is shown here rather than by whoever
 // asked for it: the button, a key press and a re-render all end up in this one place.
 o.hidden=false;
 o.innerHTML=KEYLOG.length?KEYLOG.map(k=>`<div class="kb"><kbd>${esc(k.key||'')}</kbd><span class="sm n" dir="ltr">${esc(k.code||'-')} · ${esc(k.target||'-')} · ${esc(k.outcome)}</span></div>`).join(''):`<div class="kb"><span class="sm">${L('اضغط أي زر…','Press any key…')}</span></div>`}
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
  if(moved){setPalDragging(true);const t=ev.type==='pointercancel'?null:sqFromPt(bd,ev.clientX,ev.clientY,BV.flip);if(t&&BV.mode==='edit'){bdSnap();if(pid==='x')delete BV.grid[t];else BV.grid[t]=pid;BV.ep='-';BV.err='';renderBoard()}setTimeout(()=>{setPalDragging(false)},50)}};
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
/* One repair, for a library that the old import already renamed: the search wrote the looked-up name
   into SET.me and SET.prof, so a reader's own account could be someone else's. His own account is the
   one that plays in his library, so a stored name that appears in none of his games is replaced by the
   name that appears in most of them - and only when that name is in at least ten games, so a reader who
   never imported their own games is left alone rather than renamed to a friend. */
/* The old import search wrote the looked-up name straight into his own account, so a library can still
   be wearing a stranger's name. Repairing that must never guess, and the size of the library is not
   evidence of anything: the name is restored only when there is proof of what our search wrote there.
   Two proofs count. One: he has searched that exact name, which the app writes down now. Two: the
   stored profile carries the fingerprint the old write left behind - a name with no rating, which is
   what a page-further-back answer produced when it replaced his profile. A name that plays in his own
   library is his and is never touched, whatever else is true. */
function repairOwnAccount(){
 const gs=DB.games||[];if(!gs.length)return false;
 const names=new Map();
 for(const g of gs)for(const raw of [g.w,g.b]){const n=String(raw||'').toLowerCase();if(n)names.set(n,(names.get(n)||0)+1)}
 let best='',bestN=0;for(const [n,c] of names)if(c>bestN){bestN=c;best=n}
 const searched=/** @type {Record<string,string>} */ (SET.searched||{});
 let changed=false;
 for(const s of ['c','l']){
  const cur=String((SET.me&&SET.me[s])||'').toLowerCase();if(!cur||names.has(cur))continue;
  const prof=/** @type {any} */ ((SET.prof||{})[s]||{});
  const proof=String(searched[s]||'').toLowerCase()===cur||(String(prof.name||'').toLowerCase()===cur&&!prof.rating);
  if(!proof||!best)continue;
  SET.me[s]=best;SET.prof={...(SET.prof||{}),[s]:{...prof,name:best}};changed=true;
 }
 return changed}
(async()=>{drawSign();await store.load();if(repairOwnAccount())store.set().catch(()=>{});setSite('c');wireLibrary({syncNav:syncNavGame,confirmDelete:dlgDelete});wireStats({renderMe});wireSettings({depths,dlgRestore,renderRecent,renderAbout:renderSetAbout,fitPage,engineType:()=>ENGT,version:()=>VERSION,isSecure:()=>SECURE,keyState:()=>KEYPROT});wireImport({renderMe,refreshAcct});syncNavGame();
 $('#iuser').value=SET.me.c||'';applyMotion();applyLang(true);renderMe();['c','l'].filter(s=>SET.me[s]).forEach(s=>refreshAcct(s));route('home');loadSounds();backfillCountries().catch(()=>{});ensureEngine().then(()=>{fillDepth();if(VIEW==='set')renderSet()}).catch(()=>{})})();

/* ---------- dialogs ----------
   The design's modal surface, used where the app used to act straight away or open a dropdown:
   analysis depth, paste/upload a PGN, delete a game, restore a backup. */
let DLGON=false;
function dlgOpen(html,mount){
 const r=$('#dlgroot'),p=$('#dlgpanel');if(!r||!p)return;
 if(DLGA){try{DLGA.cancel()}catch(e){/* a finished animation cannot be cancelled, and there is nothing to do about it */}DLGA=null}clearTimeout(DLGT);
 p.innerHTML=html;r.hidden=false;DLGON=true;document.body.classList.add('dlgopen');
 const f=p.querySelector('[data-autofocus]');if(f)setTimeout(()=>{try{f.focus()}catch(e){}},40);
 if(mount)mount(p);
}
/* Closing mirrors opening: the panel leaves with the reverse of the animation it arrived with,
   read from the same tokens and driven from here, then the root hides. Off collapses the token to
   1ms, so the branch below hides at once instead of waiting on an animation nobody can see. */
let DLGT=0,DLGA=null;
function dlgClose(){const r=$('#dlgroot');if(!r||r.hidden)return;
 DLGON=false;document.body.classList.remove('dlgopen');
 const p=$('#dlgpanel'),d=p&&(p.classList.contains('dlg')?p:p.querySelector('.dlg')),ms=mMs('--m-slow');
 if(!d||ms<20){r.hidden=true;return}
 try{if(DLGA)DLGA.cancel();
  DLGA=d.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY('+(mTok('--m-travel')||'-8px')+')'}],
   {duration:ms,easing:'cubic-bezier(.4,0,.2,1)',fill:'forwards'})}catch(e){r.hidden=true;return}
 clearTimeout(DLGT);
 DLGT=setTimeout(()=>{r.hidden=true;if(DLGA){try{DLGA.cancel()}catch(e){/* same: the close animation has already run to its end */}DLGA=null}},ms+20)}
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
  // The choice belongs to the dialog until Done: picking a row used to write the select and fire
  // its change event, which stored the level, so Cancel, Escape and the backdrop all kept the pick
  // the reader had just refused.
  let pick=s.selectedIndex;
  p.querySelectorAll('[data-di]').forEach(el=>el.addEventListener('click',()=>{
   pick=+el.dataset.di;
   p.querySelectorAll('[data-di]').forEach(x=>x.classList.toggle('on',x===el));
  }));
  p.querySelector('[data-done]').addEventListener('click',()=>{
   if(pick!==s.selectedIndex){s.selectedIndex=pick;s.dispatchEvent(new Event('change'))}
   dlgClose();if(VIEW==='set')renderSet()
  });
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
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="bt" data-dlgclose data-autofocus>${DLG_T('لا','No')}</button><button class="bt dn" data-ok>${DLG_T('نعم','Yes')}</button></div>`,p=>{
  p.querySelector('[data-ok]').addEventListener('click',()=>{dlgClose();store.del(id).then(()=>{
   // The game on screen is the one that just went: leaving the reader on a screen for a game that no
   // longer exists is how a delete looks like a no-op. The library is where the rest of them are.
   // P and R are imported bindings: assigning to them throws a TypeError and the delete looks like
   // nothing happened. The store's setters are the only way to clear the open game.
   if(P&&P.id===id){setGame(null);setRows(null);EX.on=false;route('lib')}
   renderLib();renderRecent()}).catch(()=>toast(L('تعذّر حذف اللعبة — لم يُحذف شيء.','Could not delete the game — nothing was removed.')))});
  dlgWire(p);
 });
}

/* Delete all games. Two clicks was the old guard, and it was the only one - the request then went
   out without the word the server insists on, so it failed anyway. The dialog shows how much is
   about to go and takes the word before the button does anything. */
function dlgWipe(){
 const n=DB.games.length;
 dlgOpen(`<div class="tl" style="font-size:18px;margin-bottom:6px">${DLG_T('حذف كل الألعاب','Delete all games')}</div>
  <div class="sm" style="line-height:1.7">${DLG_T('ستُحذف كل لعبة وكل تحليل على هذا الجهاز، ولا يمكن التراجع.','Every game and every analysis on this device will be removed. This cannot be undone.')}</div>
  <div class="gr" style="margin-top:10px"><div class="ro" style="min-height:46px;border-bottom:0"><div class="fx"><div class="nm"><span class="n">${n}</span> ${DLG_T(n===1?'لعبة':'ألعاب',n===1?'game':'games')}</div></div></div></div>
  <label class="sm" style="display:block;margin-top:12px">${DLG_T('اكتب WIPE للتأكيد','Type WIPE to confirm')}
   <input class="in n" id="wipeword" dir="ltr" autocomplete="off" spellcheck="false" style="margin-top:6px"></label>
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="bt" data-dlgclose>${DLG_T('إلغاء','Cancel')}</button><button class="bt dn" data-ok disabled>${DLG_T('احذف الكل','Delete all')}</button></div>`,p=>{
  const w=p.querySelector('#wipeword'),ok=p.querySelector('[data-ok]');
  w.addEventListener('input',()=>{ok.disabled=w.value.trim().toUpperCase()!=='WIPE'});
  // A wipe the server refuses used to end in an empty catch: the dialog closed, nothing was deleted,
  // and the reader was told nothing at all. The library is still there, so the sentence says so.
  ok.addEventListener('click',()=>{if(w.value.trim().toUpperCase()!=='WIPE')return;dlgClose();store.wipe().then(()=>{renderSet();renderRecent();toast(L('تم المسح','Deleted'))}).catch(()=>toast(L('تعذّر حذف الألعاب — لم يُحذف شيء.','Could not delete the games — nothing was removed.')))});
  dlgWire(p);
  setTimeout(()=>w.focus(),30);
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
 store.set().catch(()=>{});toast(L('تم الحفظ','Saved'));
},true);

// What the bootstrap and the frame use. Everything else in this file is private to it.
export { $, DB, L, CNTn, D, nm, gameHeader, board, graph, mv, OP, opInit, P, SET, cur };

/* The badge on the square the move landed on: the mark, and only the mark. The score used to sit
   beside it, which made a small square carry two things and put a number where chess.com puts a
   mark; the number belongs to the engine's line under the board and to the analysis list, where
   there is room to read it. It belongs to the piece that moved, so stepping back and forward carries
   it, and it is the square's own child, so flipping the board moves it too. */
function moveBadge(ex){
 const last=/** @type {any} */ (ex.hist.length?ex.hist[ex.hist.length-1].judge:null);
 let inBook=false;
 try{opInit();inBook=!!ex.hist.length&&CLOpenings.analyse(ex.hist.map(h=>String(h.san).replace(/[+#]/g,'')),/** @type {any} */ (OP),/** @type {any} */ (OPRE)).depth>=ex.hist.length}catch(e){inBook=false}
 const mark=inBook?'book':last?last.k:'';
 // No mark, no badge: an empty pill on the square is worse than nothing there.
 if(!ex.lm||!mark)return null;
 /* One icon set for the whole app. The play board used to draw the sprite here - a second set of
    marks that only this board had - while the analysis page drew the verdict's own disc with its
    glyph. He wants the analysis page's marks while playing, so this returns the shape the analysis
    board already passes: the verdict's key, which drawBoard draws as the coloured disc. */
 return {sq:ex.lm.to,k:mark};
}
