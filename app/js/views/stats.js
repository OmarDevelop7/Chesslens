// The statistics screen: your figures counted from the games saved here, and the numbers a site
// reports for the account you name. Its state is the tab it is showing. The one piece of the page it
// cannot import - drawing your name in the title bar - comes through the hook app.js wires at boot.

import { SET, DB, VIEW } from '../state/store.js';
import { L, D, GAMES } from '../i18n/index.js';
import { $, $$, esc, html, raw, nodes } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import { avatar } from '../ui/avatar.js';
import { toast } from '../ui/toast.js';
import { store } from '../services/library-store.js';
import { SITEN, HANDLE, fetchAccount, acctError } from '../services/account.js';
import * as CLStats from '../domain/stats.js';
import { eloLine } from '../util/format.js';

// SET.acct and SET.prof are open objects: a site key holds whatever that site answered. Naming them
// here keeps the screen readable without widening the store's own types.
const ACCT = /** @type {Record<string, any>} */ (SET.acct);
const PROF = /** @type {any} */ (SET.prof);

const hooks = { renderMe: () => {} };
/** app.js gives the screen the pieces of itself it cannot import. */
export const wireStats = h => Object.assign(hooks, h);

/* ---------- stats ---------- */
export async function refreshAcct(site,force){const u=SET.me[site];if(!u)return;
 if(!HANDLE.test(u)){if(VIEW==='stats')toast(L('اسم مستخدم '+SITEN[site]+' غير صالح — الأحرف والأرقام والشرطة فقط، بلا مسافات. صحّحه في الإعدادات.','That '+SITEN[site]+' username is not a valid handle — letters, digits, dash and underscore, no spaces. Fix it in Settings.'));return}
 const A=SET.acct[site];if(!force&&A&&A.u===u&&Date.now()-A.t<6e5)return;
 try{const j=await fetchAccount(site,u);
  // The avatar is a base64 data URL and can be 120k characters on its own. Keeping a copy in
  // both SET.acct and SET.prof spent most of the settings budget twice over and made saves fail.
  const prof=j.profile||{},AV=prof.avatar,rest={...prof};delete rest.avatar;
  ACCT[site]={u,t:Date.now(),profile:rest,stats:j.stats};
  // The profile is written on the live store, not on the copy this module took when it loaded: that
  // copy was null on a fresh start (the store fills SET.prof when it opens), so the account's picture
  // was read from the site and then dropped on the floor, and the header chip kept the pawn.
  if(AV){const PF=/** @type {any} */ (SET);PF.prof=PF.prof||{};PF.prof[site]={...(PF.prof[site]||{}),...rest,avatar:AV}}
  store.set().catch(()=>{});hooks.renderMe();if(VIEW==='stats')renderStats(true)}catch(e){if(VIEW==='stats')toast(acctError(e.code))}}
// The API keys the time controls by their English names. They are names a player reads, so they
// are said in the language the rest of the screen is in, not printed raw.
const MODEN={bullet:['بوليت','Bullet'],blitz:['بليتز','Blitz'],rapid:['رابيد','Rapid'],classical:['كلاسيك','Classical'],daily:['يومي','Daily']};
const modeL=k=>{const m=MODEN[k];return m?L(m[0],m[1]):k};
function acctHead(site){
 // The account a site tab is showing: who it is, which site it is on, and the Refresh that asks
 // the site again instead of waiting for the six-minute cache to run out. Both sites draw it, so
 // a Lichess account has the same card as a Chess.com one.
 const u=SET.me[site],A=ACCT[site];
 return `<div class="stcard stacct"><div class="row" style="gap:14px;min-width:0">${avatar((A&&A.profile&&A.profile.name)||u,((/** @type {any} */ (SET.prof))&&(/** @type {any} */ (SET.prof))[site]&&(/** @type {any} */ (SET.prof))[site].avatar)||null,1)}<div style="min-width:0"><b>${esc((A&&A.profile&&A.profile.name)||u)}</b><div class="mu">${eloLine(A&&A.profile)||SITEN[site]}</div></div></div><button class="btn sm" data-sync="${site}">${ic('refresh-cw')} ${L('تحديث','Refresh')}</button></div>`}
// The tabs are the accounts that are set up, then the games analysed here. A site with no username
// has nothing to show, so it gets no tab; the one you are on is kept if it still has one.
const acctSites=()=>['c','l'].filter(s=>SET.me[s]);
let STTAB='c';
let STASK_SITE='c';
// The figures the last draw put on the page, so the next draw can tell which of them changed.
let STLAST=/** @type {string[]|null} */ (null);
// Each draw takes a number: a draw overtaken by the next one stops appending.
let STGEN=0;
// The figure under "Last game", and how far it sits from the average. The accuracy read the first
// element of the pair, which is White's number whether or not you were White; the side is taken from
// the game itself. It lives here rather than inside the draw so the draw stays inside its line budget.
function lastFigures(MINE,S){
 const lastG=MINE.slice().sort((x,y)=>String(y.date||'').localeCompare(String(x.date||'')))[0];
 const lastPA=lastG?CLStats.accuracyOf(lastG):null;
 const lastMine=lastG?(lastG.me==='b'||(SET.me.c&&String(lastG.b||'').toLowerCase()===String(SET.me.c).toLowerCase())||(SET.me.l&&String(lastG.b||'').toLowerCase()===String(SET.me.l).toLowerCase()))?'b':'w':'w';
 const lastAcc=lastPA?Math.round(lastPA[lastMine==='b'?1:0]||0):0;
 return {lastAcc,delta:S.n>1?Math.round((lastAcc-(S.avgAcc||0))*10)/10:0};
}
// The cards under the headline, one per frame, so the first paint is the screen and the rest fills in.
function appendCards(el,cards,live){
 const row=document.createElement('div');row.className='strow';el.appendChild(row);
 const step=i=>{if(!live())return;if(i>=cards.length){markChanged(el);return}
  row.appendChild(nodes(cards[i]));setTimeout(()=>step(i+1),0)};
 step(0)}

// A figure that changed since the last draw fades in again instead of appearing fully formed, so a
// refresh reads as an update rather than the page being rebuilt under the reader.
function markChanged(el){
 const nums=[...el.querySelectorAll('.stnums b,.sttot b,.stheroacc b,.stcol .pv,.stopen b,.stph em')];
 const vals=nums.map(n=>/** @type {HTMLElement} */ (n).textContent.trim());
 const prev=STLAST;if(prev&&prev.length===vals.length)nums.forEach((n,i)=>{if(prev[i]!==vals[i])/** @type {HTMLElement} */ (n).setAttribute('data-chg','1')});
 STLAST=vals}
// What the accuracy card says while there is nothing to plot. Its own line, so the render function
// stays the length it was.
const accWait=(n,any)=>n===1?L('لعبة واحدة محللة حتى الآن. يظهر الاتجاه من لعبتين.','One game analysed so far. The trend appears from two.')
 :any?L('لا توجد لعبة محللة منسوبة إليك بعد. اكتب اسمك في الأعلى وستُحسب ألعابك هنا.','No analysed game is credited to you yet. Type your username above and your games count here.')
 :L('يظهر الاتجاه من لعبتين محللتين فأكثر.','The trend needs two analysed games or more.');
export function renderStats(quiet){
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
 const A=(site&&ACCT&&ACCT[site])||null,modes=(A&&A.stats&&A.stats.modes)||null;
 const resT=(site&&A&&A.stats&&A.stats.total)?A.stats.total:{w:S.W,d:S.Dr,l:S.Lo};
 const total=resT.w+resT.d+resT.l;
 const acc=Math.round(S.avgAcc||0);
 // No analysed game means no accuracy at all. Printing 0% in the hero of an account tab with
 // fourteen thousand games said the reader plays at zero, which is a claim the app cannot make:
 // the figure is a dash until there is a game behind it.
 const hasAcc=!!(S.n&&S.avgAcc!=null);
 // One population for the whole screen: the games the app can credit to this user. The hero, the
 // trend and the last-game figure all read it, so no card can say "nothing here" over a chart
 // drawn from the raw library.
 const MINE=CLStats.myGames(DB.games,names,true);
 const anyAnalysed=DB.games.some(g=>CLStats.accuracyOf(g));
 const {lastAcc,delta}=lastFigures(MINE,S);
 const importBtn=`<button type="button" class="btn pri" data-nav="home">${ic('plus')} ${L('حلّل لعبة','Analyse a game')}</button>`;
 // One shape for every empty card: what is missing, one line of why, and the action that fills it.
 const emptyCard=(h,line,act)=>`<div class="stcard"><h4>${h}</h4><div class="stempty"><p class="stquiet">${line}</p>${act||''}</div></div>`;
 const ring=`<svg class="sting" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="trk"/><circle cx="60" cy="60" r="52" class="val" stroke-dasharray="${(hasAcc?acc*3.267:0).toFixed(1)} 327"/></svg>`;
 const hero=(S.n||total)?`<div class="stcard sthero"><div class="stheroa">${ring}<div class="stheroacc"><b>${hasAcc?acc+'%':'—'}</b><span>${L('متوسط الدقة','Avg accuracy')}</span></div></div>
  <div class="stherob"><div class="stlast"><span>${L('آخر لعبة','Last game')} <b>${lastAcc?lastAcc+'%':'—'}</b></span>${S.n>1&&delta!==0&&hasAcc?`<em class="stchip ${delta<0?'neg':'pos'}">${delta>=0?'↑':'↓'} ${Math.abs(delta).toFixed(1)} ${delta>=0?L('فوق متوسطك','above your average'):L('تحت متوسطك','below your average')}</em>`:''}</div>
  ${modes&&['rapid','blitz','bullet'].some(k=>modes[k])?`<div class="stmodes">${['rapid','blitz','bullet'].map(k=>{const m=modes&&modes[k];return m?`<div><span>${modeL(k)}</span><b>${esc(m.rating||'—')}</b></div>`:''}).join('')}</div>`
   :`<div class="stmodes stsrc"><div><span>${L('المصدر','Source')}</span><b>${site?L('حساب '+SITEN[site],SITEN[site]+' account'):L('ألعابك هنا','My games here')}</b></div><div><span>${L('ألعاب محللة','Games analysed')}</span><b>${S.n}</b></div></div>`}</div></div>`
  // "Analyse at least one game" is only true when there is nothing analysed. When the library
  // holds analysed games the app cannot credit to anyone, the honest sentence is the one that
  // says so. There are two ways to be in that state and they need different words: with no
  // username the field is the card directly above this one, and with a username that matches none
  // of the saved games the field is the one in Settings, so "above" would be a lie.
  :`<div class="stcard sthero stheroempty"><div><div class="tl">${anyAnalysed?L('ألعابك هنا، لكننا لا نعرف أي لاعب أنت','Your games are here, but the app cannot tell which player is you'):L('لا توجد أرقام بعد','No figures yet')}</div><p class="stquiet">${anyAnalysed?(names.length?L('الاسم في الإعدادات لا يطابق هذه الألعاب، فلا نعرف أي لاعب أنت. صحّحه هناك وستظهر أرقامك هنا.','The name in Settings does not match these games, so the app cannot tell which player is you. Correct it there and your figures appear here.'):L('هذه الألعاب محللة، لكن التطبيق لا يعرف أي لاعب أنت. اكتب اسمك على Chess.com أو Lichess في الأعلى، وستظهر أرقامك هنا.','These games are analysed, but the app cannot tell which player is you. Type your username for Chess.com or Lichess above and your figures appear here.')):L('حلّل لعبة واحدة على الأقل، وستجد هنا متوسط دقتك ونتائجك وافتتاحياتك.','Analyse at least one game and your average accuracy, results and openings appear here.')}</p>${anyAnalysed?`<button type="button" class="btn pri" data-act="myusername">${L('اكتب اسمك','Type your username')}</button>`:importBtn}</div></div>`;
 const rt=total||1;
 const results=total?`<div class="stcard"><h4>${L('النتائج','Results')}<span class="sttot"><b class="n">${total}</b> ${L('لعبة','games')}</span></h4><div class="stbar"><i class="w" style="--p:${(resT.w/rt).toFixed(4)}"></i><i class="d" style="--p:${(resT.d/rt).toFixed(4)}"></i><i class="l" style="--p:${(resT.l/rt).toFixed(4)}"></i></div>
  <div class="stnums"><div><b class="w">${Math.round(resT.w/rt*100)}%</b><span>${L('فوز','Wins')} <i class="n">${resT.w}</i></span></div><div><b class="d">${Math.round(resT.d/rt*100)}%</b><span>${L('تعادل','Draws')} <i class="n">${resT.d}</i></span></div><div><b class="l">${Math.round(resT.l/rt*100)}%</b><span>${L('خسارة','Losses')} <i class="n">${resT.l}</i></span></div></div></div>`
  :emptyCard(L('النتائج','Results'),anyAnalysed?L('من ألعابك أنت.','From your own games.'):L('لم تُحفظ نتيجة بعد، فلا شيء لتقسيمه.','No result has been saved yet, so there is nothing to divide.'),anyAnalysed?null:importBtn);
 // One list feeds both the bars and the dates. They used to come from two places - the trend from
 // the stats and the dates from every game - so a game without an accuracy shifted every label
 // one column left of its own bar, and the card drew one bar over five empty tracks.
 const mineOf=g=>{const pa=CLStats.accuracyOf(g);if(!pa)return null;
  const b=(g.me==='b'||(SET.me.c&&String(g.b||'').toLowerCase()===String(SET.me.c).toLowerCase())||(SET.me.l&&String(g.b||'').toLowerCase()===String(SET.me.l).toLowerCase()));
  return Math.round(pa[b?1:0]||0)};
 const trendG=MINE.slice().sort((x,y)=>String(x.date||'').localeCompare(String(y.date||''))).slice(-7);
 const tr=trendG.map(mineOf),dates=trendG.map(g=>String(g.date||'').slice(5));
 const trN=tr.filter(v=>v!=null).length;
 // Three states, the same three the hero has: nothing analysed, games analysed but none the app
 // can credit to this user, or a chart. "Analyse a game" was the wrong offer in the middle case -
 // another analysis changes nothing while the attribution is missing.
 const accCard=trN<2?emptyCard(L('الدقة في آخر 7 ألعاب','Accuracy, last 7 games'),accWait(trN,anyAnalysed),trN===0&&!anyAnalysed?importBtn:null)
  :`<div class="stcard"><h4>${L('الدقة في آخر 7 ألعاب','Accuracy, last 7 games')}</h4><div class="stcols">${tr.map((v,i)=>`<div class="stcol${i===tr.length-1?' last':''}"><span class="pv">${v==null?'\u2014':Math.round(v)+'%'}</span><span class="trk"><i style="--p:${v==null?0:(Math.max(2,Math.round(v))/100).toFixed(3)}"></i></span><span class="dt">${esc(dates[i]||'')}</span></div>`).join('')}</div></div>`;
 const ph=S.phaseTotal>1?S.phase.map((v,i)=>({v,p:Math.round(v/S.phaseTotal*100),n:[L('الافتتاح','Opening'),L('الوسط','Middlegame'),L('النهاية','Endgame')][i]})):[];
 const mis=`<div class="stcard"><h4>${L('الأخطاء حسب المرحلة','Mistakes by phase')}</h4>${ph.length?ph.map(x=>`<div class="stph"><span>${x.n}</span><i><b style="--p:${(x.p/100).toFixed(3)}"></b></i><em>${x.p}%</em></div>`).join(''):`<div class="stempty"><p class="stquiet">${anyAnalysed?L('تُحسب من ألعابك أنت.','Counted from your own games.'):L('لا توجد أخطاء مسجّلة بعد. تظهر هنا مع أول تحليل.','No mistakes recorded yet. They appear with the first analysis.')}</p>${anyAnalysed?'':importBtn}</div>`}</div>`;
 const ops=Object.entries(S.openings||{}).filter(([k,v])=>k&&v.n).sort((a,b)=>b[1].n-a[1].n).slice(0,5);
 const open=ops.length?`<div class="stcard"><h4>${L('الافتتاحيات · نسبة الفوز','Openings · win rate')}</h4>${ops.map(([k,v])=>`<div class="stopen"><span>${esc(k)}</span><em>${GAMES(v.n)}</em><b>${Math.round(v.s/v.n*100)}%</b></div>`).join('')}</div>`
  :emptyCard(L('الافتتاحيات · نسبة الفوز','Openings · win rate'),anyAnalysed?L('تُقرأ من ألعابك أنت.','Read from your own games.'):L('تُقرأ الافتتاحية من اللعبة نفسها، فحلّل لعبة لتظهر هنا.','The opening is read from the game itself, so analyse one and it appears here.'),anyAnalysed?null:importBtn);
 const tabs=`<div class="sttabs" role="tablist">${SITES.map(s=>`<button type="button" data-sttab="${s}" class="${STTAB===s?'on':''}" role="tab" aria-selected="${STTAB===s?'true':'false'}">${L('حسابي على '+SITEN[s],'My '+SITEN[s]+' account')}</button>`).join('')}<button type="button" data-sttab="here" class="${STTAB==='here'?'on':''}" role="tab" aria-selected="${STTAB==='here'?'true':'false'}">${L('ألعابي هنا','My games here')}</button></div>`;
 // No username on either site: the figures above are then counted from the side each saved game
 // records, and this card is the one thing on the screen that asks for the username itself.
 const ask=names.length?'':`<div class="stcard stask"><div class="tl">${L('أضف اسمك على الموقع','Add your username')}</div><p class="stquiet">${L('نتائجك وافتتاحياتك تُحسب باسمك على Chess.com أو Lichess. اكتب الاسم مرة واحدة.','Your results and openings are counted against your name on Chess.com or Lichess. Type it once.')}</p>
  <div class="staskrow"><span class="sg" id="stsite" role="tablist"><b data-stsite="c"${STASK_SITE==='c'?' class="s"':''} role="tab">Chess.com</b><b data-stsite="l"${STASK_SITE==='l'?' class="s"':''} role="tab">Lichess</b></span><input class="in fx" id="stuser" placeholder="${L(STASK_SITE==='c'?'اسم المستخدم على Chess.com':'اسم المستخدم على Lichess',STASK_SITE==='c'?'Your Chess.com username':'Your Lichess username')}" autocomplete="off" spellcheck="false" maxlength="40"><button type="button" class="btn pri" data-stuser="1">${L('احفظ','Save')}</button></div></div>`;
 // The page is drawn in two beats: what the screen is and the headline first, then the four cards
 // under it one at a time. Building and parsing all of it in one go held the first paint for over a
 // hundred milliseconds on a slow machine, which read as the screen being slow rather than the
 // figures being new. A draw overtaken by the next one stops where it is.
 const gen=++STGEN;
 el.innerHTML=html`${raw(`<div class="pghead"><h1 class="pgt">${L('إحصائيات','Statistics')}</h1><p class="pgsub">${L(D.st_sub[0],D.st_sub[1])}</p></div>${tabs}${ask}
  ${site?acctHead(site):''}${hero}`)}`;
 appendCards(el,[accCard,results,mis,open],()=>gen===STGEN);
 if(!quiet&&site&&!modes)refreshAcct(site);
}
// The tab click called a setter that was never written. Every click on a tab threw a
// ReferenceError before the screen re-rendered, so the pill never moved and the screen never
// changed: the tabs looked dead. The setter lives next to the state it owns now.
function STsetTabValue(v){const S=acctSites();STTAB=(v==='here'||S.includes(v))?v:(S[0]||'here')}
document.addEventListener('click',e=>{const b=/** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-sttab]'));if(!b)return;STsetTabValue(b.dataset.sttab);renderStats(true);
 // Switching to an account tab asks that site, the same as opening the screen on it does: the tab
 // is the whole way to a Lichess account's numbers, so it must not sit on an empty card.
 if(b.dataset.sttab!=='here')refreshAcct(b.dataset.sttab)});
// The username the statistics screen asks for when none is set. Saving it is the same write the
// home screen makes, so the account tab and the figures appear from one place.
// The site is state, and the card is drawn from it: the segment used to carry a hard-coded lit
// Chess.com, so every re-render of this screen put the light back on Chess.com while the state
// still said Lichess - the click worked and the card forgot it.

function saveStUser(){const i=$('#stuser');if(!i)return;const u=String(i.value||'').trim();if(!u){i.focus();return}
 SET.me[STASK_SITE]=u.toLowerCase();store.set().catch(()=>{});hooks.renderMe();renderStats(true);refreshAcct(STASK_SITE,true);
 toast(L('حُفظ الاسم','Username saved'))}
document.addEventListener('click',e=>{
 const s=/** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-stsite]'));
 if(s){STASK_SITE=String(s.dataset.stsite);$$('#stsite b').forEach(b2=>b2.classList.toggle('s',b2===s));const i=$('#stuser');if(i){i.placeholder=L(STASK_SITE==='c'?'اسم المستخدم على Chess.com':'اسم المستخدم على Lichess',STASK_SITE==='c'?'Your Chess.com username':'Your Lichess username');i.focus()}return}
 const b=/** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-stuser]'));
 if(b)saveStUser()});
document.addEventListener('keydown',e=>{if(e.key!=='Enter')return;if(/** @type {HTMLElement} */ (e.target).id==='stuser'){e.preventDefault();saveStUser()}});
