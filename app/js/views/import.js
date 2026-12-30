// The import screen: pulling a player's public games from Chess.com or Lichess, showing them a page
// at a time, and handing the chosen one to the analysis. Its state is the importer, the page it is on
// and how many cards are shown. The parser it reads the site's answers with is the classic-script
// implib the page already loads, so it is reached the way the page reaches it.

import { SET, DB, IG, ISITE, setImportGames } from '../state/store.js';
import { L, moreOf } from '../i18n/index.js';
import { $, esc, html, raw } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import { emptyBox } from '../ui/boxes.js';
import { avatar } from '../ui/avatar.js';
import { flag } from '../ui/flag.js';
import { TC_KEYS, tcOf, resOf, filterImport, rowKey } from '../domain/import-filter.js';
import { store } from '../services/library-store.js';

const hooks = { renderMe: () => {} };
/** app.js gives the screen the pieces of itself it cannot import. */
export const wireImport = h => Object.assign(hooks, h);
import { api } from '../services/api.js';
import { acctError } from '../services/account.js';
import { eloLine, cardPct, fmtName } from '../util/format.js';

// The PGN/import parser is a classic script the page loads before this module; it lives on the window.
const CLIMP = /** @type {any} */ (window).CLIMP;
import { accuracyOf } from '../domain/stats.js';

/* ---------- import (desktop: via local server · self-hosted site: direct from the browser) ---------- */
const hdr=p=>{const o={};String(p).replace(/\[(\w+)\s+"([^"]*)"\]/g,(_,k,v)=>o[k]=v);return o};
/* What went wrong, in two layers: a sentence a person can act on, and the technical line the person
   who reports it needs. The second is behind a disclosure and can be copied with one click - the
   page used to show only the sentence, keyed by the code, so "The import stopped short" was all
   anyone ever saw of a 502 whose detail said exactly what had failed. */
const impHost=()=>ISITE==='l'?'lichess.org':'chess.com';
const impTech=e=>[e&&e.status?'HTTP '+e.status:'',(e&&e.code)||'',impHost(),(e&&e.detail)||''].filter(Boolean).join(' · ');
const impErrBox=(c,e)=>`<div class="cd st-card"><div class="st-in st-left st-narrow"><div class="st-rule"><div class="tl">${L('لم يكتمل الاستيراد','The import stopped short')}</div><div class="sm">${acctError(c)}</div>
 <details class="ro disc" id="impdet"><summary>${L('التفاصيل التقنية','Technical details')}</summary><div class="disc-body"><div class="sm n" id="imptech" dir="ltr" style="word-break:break-word">${esc(impTech(e))}</div></div></details>
 <button type="button" class="bt" id="impagain">${L('إعادة المحاولة','Try again')}</button></div></div></div>`;
// The profile is merged field by field, and an empty value in the new answer never erases a known one:
// the import answer carries the name, the country and the rating, and the picture only when the site
// handed it over in time, so a plain spread replaced a known avatar with '' and the card fell back to
// the pawn while the header, reading the profile from before, still had the photo.
const keepProf=(old,fresh)=>{const o={...(old||{})};for(const[k,v]of Object.entries(fresh||{}))if(v!==''&&v!=null)o[k]=v;return o};
export let IMPORTER=null;
export let IMPST={page:0,before:0,more:false,fold:false};
/* Whose games this import is about, for this import only. It is not the reader's identity and it is
   never written to SET: his account comes from settings, and a search must not be able to rename him. */
export let IMPWHO={site:'',user:''};
const fetchImport=(site,user,page,before)=>api(`/api/import?site=${site}&user=${encodeURIComponent(user)}${site==='c'?(page?'&page='+page:''):(before?'&before='+before:'')}`);
const analyzedFor=g=>DB.games.find(e=>(g.url&&e.meta&&e.meta.url===g.url)||(!g.url&&e.w===g.w.n&&e.b===g.b.n&&e.date===g.date&&e.res===g.res));
/* The avatar sits on the card's own centre line, not on the text beside it. The row does not wrap:
   a long name shortens with an ellipsis instead of pushing the picture onto a line of its own, which
   is what made the picture look off-centre whenever the name was long or the rating line was empty. */
const profileCard=p=>p?`<div class="row" style="padding:10px;background:var(--chip);border-radius:14px;flex-wrap:nowrap">${avatar(p.name,p.avatar,1)}<div style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</b><div class="mu">${eloLine(p)}</div></div></div>`:'';
/* One game, two lines, always - the site's own archive shape. Line one is White, line two is Black,
   and each line is one group: picture, flag, name and rating move together or not at all. The columns
   are fixed, so scanning down the page works and a long name shortens inside its own column instead of
   pushing the rest of the row around. A missing value leaves its column empty rather than collapsing
   it, which is why every cell is rendered even when it has nothing to say. */
function impLine(p, mine, side){
 const who=p||{};
 // Lichess does not publish a player's country in the game export, so an unknown country is common
 // there and it must read as unknown: a muted dash in the flag's slot, never a placeholder that could be
 // mistaken for a country at a glance.
 const mark=who.c?flag(who.c):'<span style="display:inline-block;width:18px;text-align:center;color:var(--mute);font-weight:700">\u2013</span>';
 // The name and the rating are two boxes, not one run of text. As one run, a 40-character name
 // took the rating with it: the cell shortened the whole line, so the number at the end of it was
 // painted nowhere. The name is the part that may shorten; the rating keeps its width.
 const cell=`<span class="nm el"><bdi>${esc(who.n||'?')}</bdi>${who.r?`<span class="sm n">${esc(who.r)}</span>`:''}</span>`;
 return `<span class="imp-line">${avatar(who.n,who.a)}${mark}${cell}`
  +(mine?`<span class="sm">${side}</span>`:'')+`</span>`;
}
function gameCard(g){const me=g.me,done=analyzedFor(g);
 const rc=!me||g.res==='1/2-1/2'||g.res==='*'?'':(g.res==='1-0')===(me==='w')?'w':'l';
 const res=rc==='w'?`<span class="rs w">\u2713 ${L('\u0643\u0633\u0628\u062a','Won')}</span>`:rc==='l'?`<span class="rs l">\u2715 ${L('\u062e\u0633\u0631\u062a','Lost')}</span>`:`<span class="rs d"><span style="display:inline-block;transform:translateY(.5px)">=</span> ${L('\u062a\u0639\u0627\u062f\u0644','Draw')}</span>`;
 const sideW=L('\u0628\u0627\u0644\u0623\u0628\u064a\u0636','as White'), sideB=L('\u0628\u0627\u0644\u0623\u0633\u0648\u062f','as Black');
 const acc=done?accuracyOf(done):null,ap=acc?(me==='w'?acc[0]:acc[1]):null;
 const bar=ap!=null?`<span class="accwrap"><span class="bar"><i style="width:${Math.round(ap)}%;background:${ap>=75?'var(--color-accent)':ap>=60?'var(--color-caution)':'var(--color-warning)'}"></i></span><span class="n">${cardPct(ap)}</span></span>`
   :`<button type="button" class="btn" data-gurl="${esc(rowKey(g))}" style="height:32px">${L('\u062d\u0644\u0651\u0644','Analyze')}</button>`;
 const nm=(String(g.pgn||'').match(/\d+\./g)||[]).length;
 // A narrow window keeps the two lines and the players' group whole and drops the two columns that can
 // live without: the opening and the time control. A row that shortens its names to five letters so a
 // date can stay is a row that lost the thing it is about.
 const wide=innerWidth>=1000;
 // Below 560 the row keeps the result, the players and the accuracy, and drops the moves count and
 // the date. The fixed columns took 348 of the 388 a 420 window has, which left the players' group
 // 8px: the name was laid out beside a column that had no width, so it was cut and the side label
 // landed on top of it. The two dropped columns are the ones that can live without at that width, the
 // same rule the wide row uses for the opening and the time control.
 const compact=innerWidth<560;
 const grid=wide?'74px minmax(0,1fr) minmax(88px,1fr) 62px 92px 62px 122px':compact?'44px minmax(0,1fr) 88px':'62px minmax(0,1fr) 96px 86px 104px';
 return `<div class="ro k impg" style="display:grid;grid-template-columns:${grid};align-items:center;column-gap:${wide?10:8}px" data-open-card="${done?esc(done.id):''}">${res}
  <span class="imp2">${impLine(g.w,me==='w',sideW)}${impLine(g.b,me==='b',sideB)}</span>
  ${wide?`<span class="imp-col op el">${esc(g.open||'')}</span>`:''}
  ${compact?'':`<span class="imp-col n" style="white-space:nowrap">${nm?`${nm} ${L('نقلة','moves')}`:''}</span>`}
  ${compact?'':`<span class="imp-col n">${esc(g.date||'')}</span>`}
  ${wide?`<span class="imp-col n">${esc(g.tc||'')}</span>`:''}
  <span class="imp-acc">${bar}</span></div>`}
/* ---------- finding an old game (5.2 search, 5.3 filters) ----------
   The rules themselves live in js/domain/import-filter.js, where a test can hold them; this is the
   bar that drives them. Nothing here fetches: it narrows the games already in hand, and when the
   answer is not among them the reader is offered a search that pages backwards and can be stopped. */
export const IMPQ = { q: '', tc: 'all', res: 'all', stop: false, busy: false };

// The app's segmented controls are <b> elements inside .sg, and that is what carries the pill
// styling here too: a <button> in this strip drew as a bare white box.
const chipBtn = o => `<b role="tab" tabindex="0" aria-selected="${o.on}" class="${o.on ? 'on' : ''}" data-${o.kind}="${o.key}">${esc(o.label)} <span class="n">${o.n}</span></b>`;
// A changed list settles instead of jumping: every row takes the next step of the same stagger.
function settle(){
 // The rows live inside the list's own <div class="gr">, one level below #gl, so a selector for the
 // direct children of #gl found nothing and the list arrived in one frame however many games it held.
 const rows=[...document.querySelectorAll('#gl .ro.k.impg')];
 rows.forEach((el,i)=>{if(el instanceof window.HTMLElement){el.classList.add('stg');el.style.setProperty('--n',String(Math.min(i,8)))}});
}
const countBy = (list, fn) => list.reduce((a, g) => { const k = fn(g); if (k) a[k] = (a[k] || 0) + 1; return a; }, /** @type {Record<string,number>} */ ({}));
function paintTimeChips() {
  const el = $('#itc');
  if (!el) return;
  const c = countBy(IG, tcOf);
  el.innerHTML = html`${raw(/* Two chips reading "All 232" sat next to each other - one filtering the speed, one the result - and
     a reader cannot tell which is which. Each group's clear chip names its own group, and both keep
     their counts. */
  chipBtn({ kind: 'itc', key: 'all', label: L('كل السرعات', 'All speeds'), n: IG.length, on: IMPQ.tc === 'all' })
    + TC_KEYS.filter(k => c[k]).map(k => chipBtn({ kind: 'itc', key: k, label: fmtName(k), n: c[k], on: IMPQ.tc === k })).join(''))}`;
}
function paintResultChips() {
  const el = $('#ires');
  if (!el) return;
  const c = countBy(IG, resOf);
  const one = (key, label) => chipBtn({ kind: 'ires', key, label, n: key === 'all' ? IG.length : c[key] || 0, on: IMPQ.res === key });
  el.innerHTML = html`${raw(one('all', L('كل النتائج', 'All results')) + one('w', L('كسبت', 'Won')) + one('l', L('خسرت', 'Lost')) + one('d', L('تعادل', 'Draw')))}`;
}
/** The filter bar: the two chip rows, their counts, and the clear action. */
function paintFilters() {
  const bar = $('#impf');
  if (!bar) return;
  bar.hidden = !IG.length;
  if (!IG.length) return;
  const srch = /** @type {HTMLInputElement} */ ($('#isrch'));
  if (srch && srch.value !== IMPQ.q) srch.value = IMPQ.q;
  paintTimeChips();
  paintResultChips();
  const clr = $('#iclear');
  if (clr) { clr.textContent = L('مسح', 'Clear'); clr.disabled = !(IMPQ.q || IMPQ.tc !== 'all' || IMPQ.res !== 'all'); }
}

/* One page back, then another, while the reader watches: the search is only worth offering when the
   answer is not in the games already loaded. Stop is checked between pages, so it takes effect at
   the next boundary rather than mid-request, and the line says how far it has got. */
async function searchOlder() {
  if (IMPQ.busy) return;
  IMPQ.busy = true; IMPQ.stop = false;
  // The empty block paints the searching line itself, so a page arriving only redraws the list.
  const paint = () => renderGames();
  try {
    while (IMPST.more && !IMPQ.stop) {
      paint();
      await doImport(true);
      if (filterImport(IG, IMPQ.q, IMPQ.tc, IMPQ.res).length || !IMPST.more) break;
      await new Promise(r => setTimeout(r, 400));
    }
  } finally {
    IMPQ.busy = false;
    renderGames();
  }
}
/** The line under an empty result: what was searched, and the way further back. */
function olderButton() {
  return IMPST.more && !(/** @type {any} */ (IMPST).fail)
    ? `<button type="button" class="showmore" id="imore">${ic('history')} ${L('ألعاب أقدم', 'Load older games')}</button>` : '';
}

function emptySearchBox() {
  const more = IMPST.more && !(/** @type {any} */ (IMPST).fail);
  const what = IMPQ.q ? `«${esc(IMPQ.q)}»` : L('هذه الفلاتر', 'these filters');
  // One block, one state: while the search is running it says where it has got to and offers Stop;
  // otherwise it offers the single action that goes further back.
  const action = IMPQ.busy
    ? `<span class="sm impwait" id="impsearch"><span class="sp lg"></span><span>${L('أبحث في ألعاب أقدم', 'Searching older games')} · <span class="n">${IG.length}</span></span></span><button type="button" class="bt" data-impstop="1">${L('إيقاف', 'Stop')}</button>`
    : more ? `<button type="button" class="bt" id="impsearch" data-impsearch="1">${ic('history')} ${L('ابحث في ألعاب أقدم', 'Search older games')}</button>` : '';
  return `<div class="ro" id="impempty"><div class="fx"><div class="nm">${L('لا توجد لعبة مطابقة', 'No matching game')}</div>
   <div class="sm">${L('لا شيء في الألعاب المحمّلة يطابق', 'Nothing in the loaded games matches')} ${what}.</div></div>${action}</div>`;
}


/* A big account brings back 1500 games in one go, and every card is two avatars and a row of
 facts: 341ms and 38,000 elements here, several times that on a slow machine. The list draws a
 page of them and offers the rest, the same way the library does. */
/* Ten at a time. The list used to open with forty rows and every press of "show more" added forty
   more; he asked for a short list with a button, and ten is a screenful he can read before the page
   does a long build. Each press adds ten. */
let IMPWIN=10;
const IMPSTEP=10;
/* The profile card is filled by hand when an import answers, so a language change left it in the
   language it was built in - the account card under his name read "309 · سريع" on an English screen.
   The last answer is kept and the card is redrawn from it with the rest of the page. */
export let IMPPROF=null;
export function paintProfile(){
 const pf=$('#iprof');if(!pf)return;
 if(!IMPPROF){pf.innerHTML='';return}
 pf.innerHTML=html`${raw(profileCard(IMPPROF))}`}
/* Which of the two states the list under the filters is in. It is kept here so the hand-over can be
   detected: a filter that empties the list, and the Clear that fills it again, are the same change in
   opposite directions and both have to look like a state change rather than a frame dropping. */
let IMPSHAPE='';
export function renderGames(head){
 paintProfile();
 paintFilters();
 const hits=filterImport(IG,IMPQ.q,IMPQ.tc,IMPQ.res);
 const shape=hits.length?'list':'empty';
 const handover=IMPSHAPE!==''&&IMPSHAPE!==shape;
 IMPSHAPE=shape;
 const shown=hits.slice(0,IMPWIN),left=hits.length-shown.length;
  // One state at a time under the list. When nothing matches, the empty block carries the way
  // forward itself: the search-in-progress line, or the one action that goes further back. The
  // "load older games" button belongs to a list that has games in it, not to an empty answer.
  const tail = hits.length
    ? (left > 0 ? `<button type="button" class="showmore" data-impmore="1">${moreOf(Math.min(IMPSTEP, left), IG.length)}</button>` : '')
      + olderButton()
    : emptySearchBox();
 $('#gl').innerHTML=html`${raw((head?`<p class="mu" style="margin:0 0 8px">${head}</p>`:'')
  +`<button type="button" class="hd accthd" data-impfold="1" aria-expanded="${IMPST.fold?'false':'true'}"><span>${L('ألعاب الحساب','Account games')} · <span class="n">${IG.length}</span></span>${ic('chevron-down')}</button><div class="gr"${IMPST.fold?' hidden':''}>`+shown.map(gameCard).join('')
  +tail
  +((/** @type {any} */ (IMPST).fail)?`<div class="showmore" id="impfail" role="status"><span>${L('تعذّر تحميل ألعاب أقدم.','Could not load older games.')} <span class="sm">${acctError((/** @type {any} */ (IMPST).fail).code)}</span></span><button type="button" class="bt" data-impretry="1">${L('إعادة المحاولة','Try again')}</button></div>`:'')+'</div>')}`;
 // Every list this function writes settles the same way, so a filter, a search and a fresh import all
 // arrive one row after another instead of landing in one frame.
 // The two states hand over to each other on the scale a view arrives on. Re-adding the class is what
 // restarts the animation when the same hand-over happens twice in a row.
 if(handover){const gl=$('#gl');if(gl){gl.classList.remove('impswap');void gl.offsetWidth;gl.classList.add('impswap')}}
 settle();}
// The bar's own listeners, wired once: the elements are in the page, not in a render.
(function wireFilterBar(){
  const bar = $('#impf');
  if (!bar) return;
  bar.addEventListener('click', e => {
    const t = /** @type {HTMLElement} */ (e.target);
    const tc = t.closest('[data-itc]'), rs = t.closest('[data-ires]');
    if (tc) { IMPQ.tc = tc.getAttribute('data-itc') || 'all'; IMPWIN = IMPSTEP; renderGames(); return; }
    if (rs) { IMPQ.res = rs.getAttribute('data-ires') || 'all'; IMPWIN = IMPSTEP; renderGames(); return; }
    if (t.closest('#iclear')) { IMPQ.q = ''; IMPQ.tc = 'all'; IMPQ.res = 'all'; IMPWIN = IMPSTEP; renderGames(); return; }
  });
  const srch = $('#isrch');
  if (srch) srch.addEventListener('input', () => { IMPQ.q = /** @type {HTMLInputElement} */ (srch).value; IMPWIN = IMPSTEP; renderGames(); });
})();
// The two actions the games list offers: search further back, and stop that search.
document.addEventListener('click', e => {
  const t = /** @type {HTMLElement} */ (e.target);
  if (t.closest('[data-impsearch]')) { searchOlder(); return; }
  if (t.closest('[data-impstop]')) { IMPQ.stop = true; }
  // The show-more button belongs to the list, so it is answered where the list's own window lives.
  // The handler in app.js incremented a variable of the same name in another module, so the press
  // redrew the list with the old count and nothing grew.
  if (t.closest('[data-impmore]')) { IMPWIN += IMPSTEP; renderGames(); return; }
});
export async function doImport(more){
 const u=$('#iuser').value.trim(),box=$('#gl'),pf=$('#iprof');
 if(!/^[A-Za-z0-9_-]{2,40}$/.test(u)){box.innerHTML=html`${raw(emptyBox('triangle-alert',L('اسم المستخدم غير صالح','Invalid username')))}`;return}
 const page=more?IMPST.page+1:0,before=more?IMPST.before:0;
 if(!more){setImportGames([]);IMPWIN=IMPSTEP;pf.innerHTML='';box.innerHTML=html`${raw('<div class="empty"><span class="sp"></span></div>')}`}else $('#imore')&&($('#imore').disabled=true);
 $('#igo').disabled=true;
 try{const j=await fetchImport(ISITE,u,page,before);/** @type {any} */ (IMPST).fail=null;
  setImportGames(more?IG.concat(j.games||[]):(j.games||[]));IMPST={page,before:IG.length?Math.min(...IG.map(g=>g.t||Infinity)):0,more:!!j.more,fold:IMPST.fold};
  /* The search is not the reader. Typing a friend's name to look at their games used to write that
     name into his own account - SET.me and SET.prof both - which renamed him in the header, put the
     friend's picture on him, changed the rating under his name and overwrote the username on the
     settings card. His own account is written only from settings, by him. The searched name is a
     transient value: it belongs to this import and to nothing else, so the games are marked with the
     side the server found for that name and the profile card shows the searched profile directly. */
  IMPWHO={site:ISITE,user:u.toLowerCase()};
  // The searched name is written down as a search, never into his account. It is the proof the repair
  // at start-up needs: a stored name that matches a search we ran is a name we put there, not his.
  SET.searched={...(SET.searched||{}),[ISITE]:u.toLowerCase()};
  // The recent-results strip on the home screen belongs to the reader's own account, so it is only
  // refreshed when the games being imported are his.
  if((SET.me[ISITE]||'')===u.toLowerCase()){SET.recent={...(SET.recent||{}),[ISITE]:IG.slice(0,150).map(g=>({res:g.res,me:g.me,date:g.date}))};store.set().catch(()=>{});hooks.renderMe()}
  // A re-import of the same account, or a fetch that came back without a picture, used to replace
  // the profile with an empty one: the avatar the app already had was thrown away and the card fell
  // back to the pawn. keepProf was written for this and never called - the new answer wins where it
  // has something to say, and what it does not say keeps the value the card is already showing.
  IMPPROF=keepProf(IMPPROF,j.profile);
  pf.innerHTML=html`${raw(profileCard(IMPPROF))}`;
  if(IG.length){renderGames()}else box.innerHTML=html`${raw(emptyBox('search',L('لم يتم العثور على ألعاب.','No games found.')))}`}
 catch(e){const code=/** @type {any} */ (e).code;if(!more)box.innerHTML=html`${raw(impErrBox(code,e))}`;else{/** @type {any} */ (IMPST).fail={code};renderGames()}}
 $('#igo').disabled=false}
/* many games in one PGN (Chess.com "Download games", Lichess export…) */
export const splitPgn=t=>String(t).replace(/\r/g,'').trim().split(/\n\s*(?=\[Event )/).filter(x=>/\[White /.test(x));
export function cardFromPgn(p){const h=hdr(p),names=[SET.me.c,SET.me.l].filter(Boolean).map(x=>x.toLowerCase()),w=String(h.White||'').toLowerCase(),b=String(h.Black||'').toLowerCase();
 return{pgn:p,w:{n:h.White||'?',r:h.WhiteElo||'',a:''},b:{n:h.Black||'?',r:h.BlackElo||'',a:''},res:h.Result||'*',date:(h.Date||'').replace(/\./g,'-'),tc:h.TimeControl?CLIMP.fmtTC(h.TimeControl):'',cls:'',open:h.Opening||'',url:h.Link||'',me:names.includes(w)?'w':names.includes(b)?'b':null}}
// A file that holds more than one game is refused, not trimmed to its first or its last: the reader
// cannot tell which game they are looking at. The message goes in the paste card's own error line
// and in the import area the file came from, so it appears wherever the reader is looking.
export function refuseMultiGame(){
 const t=L('هذا الملف يحتوي على أكثر من لعبة. افتح لعبة واحدة في كل مرة.','This file holds more than one game. Open one game at a time.');
 // The message lives in the paste card, so the card is opened for it: a refusal the reader cannot
 // see is the same as no message at all.
 const card=$('#pgnc');if(card)card.hidden=false;
 const msg=$('#msg');if(msg){msg.className='err';msg.textContent=t;msg.scrollIntoView({block:'nearest'})}
 const gl=$('#gl');if(gl)gl.innerHTML=html`${raw('<div class="ro"><div class="fx"><div class="sm">'+esc(t)+'</div></div></div>')}`;
}
