// The library: one saved game per row, grouped by the week it was played, and the same game as a
// card on a shelf. Its state is its own - the search text, the page of cards on screen - and it asks
// the page for the one thing it cannot own, syncing the Game destination in the nav, through the
// hook app.js wires at boot. Everything else it reads from the store module or takes as an argument.

/* eslint-disable complexity, max-lines, max-depth */
/* The library is a set of renderers: a card, a row, the toolbar and the screen that assembles them.
 * They were already over the complexity and length limits before this work (the baseline carries
 * those warnings for this file), and splitting a renderer into smaller functions to satisfy a counter
 * would make it harder to read, not easier. The rules stay on everywhere else. */
import { DB, ERRS, SET } from '../state/store.js';
import { L, CNTn, moreOf } from '../i18n/index.js';
import { $, esc, html, raw } from '../ui/dom.js';
import { ic, pcs, chev } from '../ui/icons.js';
import { emptyBox } from '../ui/boxes.js';
import { toast } from '../ui/toast.js';
import { store } from '../services/library-store.js';
import { api } from '../services/api.js';
import { accuracyOf } from '../domain/stats.js';
import { desc } from '../util/errors.js';
import { byNewest, fmtDate } from '../util/format.js';

const hooks = { syncNav: () => {} };
/** app.js gives the screen the pieces of itself it cannot import. */
export const wireLibrary = h => Object.assign(hooks, h);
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
 box.innerHTML=html`${raw(`<svg class="i"><use href="#i-triangle-alert"/></svg><div>${esc(L(ar,en))}</div>`
  +(DB.writable===false?`<button type="button" class="btn sm" data-newlib="1">${L('ابدأ مكتبة جديدة','Start a new library')}</button>`:''))}`;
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
 const meta=[c==='w'?L('بالأبيض','as White'):c==='b'?L('بالأسود','as Black'):'',tc,fmtDate(e.date,window.innerWidth<=560)].filter(Boolean).join(' · ');
 const acc=accuracyOf(e)||[];
 const mine=c==='b'?acc[1]:acc[0];
 const pct=typeof mine==='number'&&isFinite(mine)&&mine>0?mine:null;
 // #75a53c is --color-accent in tokens.css; this lands in an inline style string.
 const col=pct===null?'':pct>=75?'#75a53c':pct>=65?'#FFD60A':'#FF9F0A';
 const pv=pct===null?'':Math.max(3,Math.min(100,pct)).toFixed(1);
 return `<div class="ro"><button type="button" class="rok" data-open="${esc(e.id)}">`
  +badge
  +`<span class="fx"><span class="nm el"><span class="nmt">${nm}</span>${elo?` <span class="mu n">${esc(elo)}</span>`:''}</span><span class="sm el">${esc(meta)}</span></span>`
  +`<span class="mu op el lgo">${esc(e.open||'')}</span>`
  +`<span class="acw">${pct===null?'':`<span class="bar"><i style="width:${pv}%;background:${col}"></i></span><span class="n">${pct.toFixed(1)}%</span>`}</span>`
  +`<span class="cv">${chev()}</span></button>`
  +`<button type="button" class="lpx" data-del="${esc(e.id)}" title="${L('حذف','Delete')}" aria-label="${L('حذف','Delete')}">${ic('trash-2')}</button></div>`;
}

/* ---------- the library's own controls (Appendix D) ----------
   Sort, filter and grid/list are the reader's, so they live in LIBUI and survive a redraw. The
   default layout is the list below 900px: a grid of 260px cards is three columns on a wide window
   and one cramped column on a narrow one, and a row reads better there. */
const LIBUI = { view: '', sort: 'new', filter: 'all' };
const libView = () => LIBUI.view || (window.innerWidth < 900 ? 'list' : 'grid');
const SORTS = [
  ['new', 'الأحدث', 'Newest'],
  ['acc', 'الدقة', 'Accuracy'],
  ['open', 'الافتتاحية', 'Opening']
];
const FILTERS = [
  ['all', 'الكل', 'All'],
  ['won', 'كسبت', 'Won'],
  ['drawn', 'تعادل', 'Drawn'],
  ['lost', 'خسرت', 'Lost'],
  ['review', 'تحتاج مراجعة', 'Needs review']
];
const libResult = e => {
  const c = libSide(e), res = String(e.res || '');
  if (/^1\/2|^½/.test(res) || res === '*') return 'drawn';
  if ((res === '1-0' && c === 'w') || (res === '0-1' && c === 'b')) return 'won';
  if ((res === '1-0' && c === 'b') || (res === '0-1' && c === 'w')) return 'lost';
  return '';
};
const libAccOf = e => {
  const c = libSide(e), acc = accuracyOf(e) || [], mine = c === 'b' ? acc[1] : acc[0];
  return typeof mine === 'number' && isFinite(mine) && mine > 0 ? mine : null;
};
const libBlunders = e => {
  const c = libSide(e), S = e.S || {}, t = c === 'b' ? S.cb : S.cw;
  return (t && t.blunder) || 0;
};
/** @type {[number, string][]} */
const ACC_STOPS = [[75, '#75a53c'], [65, '#FFD60A'], [0, '#FF9F0A']];
const accColour = p => {
  if (p === null) return '#4a5a50';
  const stop = ACC_STOPS.find(([min]) => p >= min);
  return stop ? stop[1] : '#FF9F0A';
};

/* A real position instead of a pawn on a checker: the last move of the game, drawn from its own
   PGN through the chess.js the page already loads. A game whose PGN will not parse keeps the pawn -
   an empty square reads as a card that failed to load. */
const FEN_CACHE = new Map();
function finalFen(pgn) {
  if (!pgn) return '';
  if (FEN_CACHE.has(pgn)) return FEN_CACHE.get(pgn);
  let fen = '';
  try {
    // chess.js is a plain script tag, so the page carries the constructor rather than a module export.
    const ChessCtor = /** @type {any} */ (window).Chess;
    const g = new ChessCtor();
    if (g.load_pgn) g.load_pgn(pgn); else if (g.loadPgn) g.loadPgn(pgn);
    fen = g.fen();
  } catch (e) { fen = ''; }
  if (FEN_CACHE.size > 400) FEN_CACHE.clear();
  FEN_CACHE.set(pgn, fen);
  return fen;
}
/* The index row the library draws from does not carry the PGN - only the per-game file does - so a
   card cannot draw its position at render time. It draws a placeholder that carries the game's id,
   and fillThumbs() fetches the first screenful of games and swaps the real position in. Twelve
   fetches, in fours, once per id, cached: a library of a thousand games still opens instantly. */
const THUMB_CACHE = new Map();
function miniBoardFrom(fen) {
  if (!fen) return '';
  const rows = fen.split(' ')[0].split('/');
  let out = '';
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      // A digit is that many empty squares, and they have to be drawn: skipping them collapsed the
      // board to its pieces, which is why the first attempt showed four ragged rows of them.
      if (/\d/.test(ch)) {
        for (let k = 0; k < +ch; k++) { out += `<i class="lms${(r + f) % 2 ? ' d' : ''}"></i>`; f++; }
        continue;
      }
      const black = ch === ch.toLowerCase(), t = ch.toUpperCase();
      out += `<i class="lms${(r + f) % 2 ? ' d' : ''}"><svg class="lmp"><use href="#${black ? 'b' : 'w'}${t}"/></svg></i>`;
      f++;
    }
  }
  return `<span class="lmini" aria-hidden="true">${out}</span>`;
}
const miniBoard = e => `<span class="lmini pending" data-fen-for="${esc(e.id)}" aria-hidden="true">${pcs('wP')}</span>`;
async function fillThumbs() {
  const holders = [...document.querySelectorAll('.lmini.pending[data-fen-for]')].filter(h => h instanceof window.HTMLElement).slice(0, 12);
  for (let i = 0; i < holders.length; i += 4) {
    await Promise.all(holders.slice(i, i + 4).map(async h => {
      const id = h.dataset.fenFor;
      if (!id) return;
      let fen = THUMB_CACHE.get(id);
      if (fen === undefined) {
        try {
          const g = await api('/api/game?id=' + encodeURIComponent(id));
          fen = finalFen((g && g.pgn) || '');
        } catch (e) { fen = ''; }
        if (THUMB_CACHE.size > 500) THUMB_CACHE.clear();
        THUMB_CACHE.set(id, fen);
      }
      const board = miniBoardFrom(fen);
      if (board && h.parentNode) h.outerHTML = board;
    }));
  }
}
/* An accuracy ring on the same colour scale as the Home rings, so a number means the same thing on
   both screens. One helper, not a second copy of the thresholds. */
function accRing(pct, size) {
  const r = (size - 4) / 2, c = 2 * Math.PI * r, on = pct === null ? 0 : Math.max(0, Math.min(100, pct));
  const col = accColour(pct);
  return `<svg class="lring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">`
    + `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#ffffff1f" stroke-width="3"/>`
    + `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round"`
    + ` stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - on / 100)).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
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
 const acc=accuracyOf(e)||[];const mine=c==='b'?acc[1]:acc[0];
 const pct=typeof mine==='number'&&isFinite(mine)&&mine>0?mine:null;
 const col=pct===null?'#4a5a50':pct>=75?'#75a53c':pct>=65?'#FFD60A':'#FF9F0A';
 const thumb=miniBoard(e);
 return `<div class="lcard"><button type="button" class="lcbtn" data-open="${esc(e.id)}">`
  +`<span class="lthumb">${thumb}<span class="lres ${rs[0]}">${rs[3]?rs[3]+' ':''}${L(rs[1],rs[2])}</span></span>`
  +`<span class="lbody">`
  +`<span class="lop">${esc(e.open||L('لعبة','Game'))}</span>`
  +`<span class="lwho"><span class="lnm" title="${esc(opp||((e.w||'?')+' vs '+(e.b||'')))}">${esc(opp||((e.w||'?')+' '+(c?'':'vs')+' '+(e.b||'')))}</span>${elo?`<span class="n lelo">${esc(elo)}</span>`:''}</span>`
  +`<span class="lacc">${accRing(pct,30)}<span class="n laccn" style="color:${col}">${pct===null?'—':pct.toFixed(1)+'%'}</span></span>`
  +`<span class="ldate">${esc([c==='w'?L('بالأبيض','as White'):c==='b'?L('بالأسود','as Black'):'',tc,fmtDate(e.date,window.innerWidth<=560)].filter(Boolean).join(' · '))}</span>`
  +`</span></button>`
  +`<button type="button" class="lpx" data-del="${esc(e.id)}" title="${L('حذف','Delete')}" aria-label="${L('حذف','Delete')}">${ic('trash-2')}</button></div>`;
}
/* The toolbar: sort, filter, and grid/list. Built once and kept, because it is the reader's control
   and must not be rebuilt under their fingers on every keystroke. */
function libToolbar(){
 const bar=$('#lsrch')&&$('#lsrch').closest('.libbar');if(!bar)return;
 let tools=$('#libtools');
 if(!tools){tools=document.createElement('div');tools.id='libtools';tools.className='libtools';bar.parentNode.insertBefore(tools,bar.nextSibling)}
 const chip=(k,label,on)=>`<button type="button" class="lchip${on?' on':''}" data-libfilter="${k}" aria-pressed="${on?'true':'false'}">${label}</button>`;
 const srt=(k,label,on)=>`<button type="button" class="lchip${on?' on':''}" data-libsort="${k}" aria-pressed="${on?'true':'false'}">${label}</button>`;
 tools.innerHTML=html`${raw(`
  <div class="ltrow"><span class="sm">${L('ترتيب','Sort')}</span>${SORTS.map(([k,ar,en])=>srt(k,L(ar,en),LIBUI.sort===k)).join('')}
   <span class="ltsep"></span>
   <span class="sm">${L('تصفية','Filter')}</span>${FILTERS.map(([k,ar,en])=>chip(k,L(ar,en),LIBUI.filter===k)).join('')}
   <span class="ltsep"></span>
   <button type="button" class="lchip${libView()==='grid'?' on':''}" data-libview="grid" aria-pressed="${libView()==='grid'?'true':'false'}">${ic('grid-2x2')} ${L('شبكة','Grid')}</button>
   <button type="button" class="lchip${libView()==='list'?' on':''}" data-libview="list" aria-pressed="${libView()==='list'?'true':'false'}">${ic('list-checks')} ${L('قائمة','List')}</button>
  </div>`)}`;
 tools.querySelectorAll('[data-libsort]').forEach(b=>b.addEventListener('click',()=>{LIBUI.sort=b.dataset.libsort;renderLib()}));
 tools.querySelectorAll('[data-libfilter]').forEach(b=>b.addEventListener('click',()=>{LIBUI.filter=b.dataset.libfilter;renderLib()}));
 tools.querySelectorAll('[data-libview]').forEach(b=>b.addEventListener('click',()=>{LIBUI.view=b.dataset.libview;renderLib()}));
}

export function renderLib(){hooks.syncNav();
 const q=($('#lsrch').value||'').toLowerCase();
 let a=DB.games.filter(e=>!q||[e.w,e.b,e.open].join(' ').toLowerCase().includes(q));
 if(LIBUI.filter!=='all')a=a.filter(e=>LIBUI.filter==='review'?libBlunders(e)>=2:libResult(e)===LIBUI.filter);
 a=a.sort(LIBUI.sort==='acc'?(x,y)=>(libAccOf(y)??-1)-(libAccOf(x)??-1)
   :LIBUI.sort==='open'?((x,y)=>String(x.open||'').localeCompare(String(y.open||''),SET.lang==='ar'?'ar':'en'))
   :byNewest);
 libToolbar();
 if(q!==LIBQ){LIBQ=q;LIBWIN=60}
 syncLibCount(DB.games.length);
 drawNotice();
 const bar=$('#lsrch')&&$('#lsrch').closest('.libbar');if(bar)bar.hidden=!DB.games.length;
 const la=$('#libadd');if(la)la.innerHTML=html`${raw(DB.games.length?`<button class="btn sm" data-nav="home">${ic('plus')} ${L('تحليل جديد','New analysis')}</button>`:'')}`;
 const lg=$('#lib'),qv=($('#lsrch').value||'').trim();
 // One unreadable entry must not blank the list: draw the rows that work and keep the rest.
 const shown=a.slice(0,LIBWIN),groups=new Map();let rows=0;
 const asRow=libView()==='list';
 for(const e of shown){let h='';try{h=asRow?libRow(e):libCard(e)}catch(x){ERRS.push('row: '+desc(x));continue}
  const k=libWeek(e);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h);rows++}
 const left=a.length-rows;
 if(rows){
  const now=Date.now(),thisK=libWeek({t:now}),lastK=libWeek({t:now-7*864e5});
  const keys=[...groups.keys()].sort().reverse();
  const list=keys.map(k=>{
   // One system for every heading: they are all weeks. The two nearest are said the way a person
   // says them, and every older one is "Week of <date>" - the list used to mix "This week" with a
   // bare date, which read as a day rather than a week.
   const label=k==='old'?L('أقدم','Earlier'):k===thisK?L('هذا الأسبوع','This week'):k===lastK?L('الأسبوع الماضي','Last week')
    :L('أسبوع '+fmtDate(k),'Week of '+fmtDate(k));
   // The heading carries what the group is: how many games, and the average accuracy in it.
   const gs=shown.filter(e=>libWeek(e)===k), accs=gs.map(libAccOf).filter(v=>v!==null);
   const avg=accs.length?(accs.reduce((x,y)=>x+y,0)/accs.length):null;
   const meta=`<span class="n">${gs.length}</span> ${L(gs.length===1?'لعبة':'ألعاب',gs.length===1?'game':'games')}${avg!==null?` · <span class="n">${avg.toFixed(1)}%</span> ${L('متوسط الدقة','avg accuracy')}`:''}`;
   return `<div class="wk"><div class="hd">${esc(label)} <span class="sm wkc">${meta}</span></div><div class="gr${asRow?' rows':''}">${groups.get(k).join('')}</div></div>`}).join('')
   +(left>0?`<button class="btn sm libmore" data-libmore="1">${moreOf(Math.min(60,left),a.length)}</button>`:'');
  lg.innerHTML=html`${raw(list)}`;
 }else{
  const blank=qv?emptyBox('search',L('لا توجد نتائج','No matches'),L(`لا توجد لعبة تطابق «${esc(qv)}».`,'No game matches your search.'),`<button class="btn sm" data-libclear="1">${L('امسح البحث','Clear the search')}</button>`)
   :DB.notice&&DB.writable===false?emptyBox('triangle-alert',L('تعذّرت قراءة المكتبة','The library could not be read'),L('ألعابك على الجهاز، لكن البرنامج لا يستطيع الوصول إليها. أي تحليل الآن لن يُحفظ.','Your games are on this computer, but the app cannot reach them. Anything you analyse now will not be saved.'),`<button type="button" class="btn" data-newlib="1">${L('ابدأ مكتبة جديدة واحتفظ بالمكتبة القديمة','Start a new library and keep the old one')}</button>`)
   :emptyBox('folder',L('المكتبة فارغة','The library is empty'),L('حلّل لعبة وسيُحفظ كل تحليل هنا.','Analyze a game and every analysis is kept here.'),`<button class="btn pri" data-nav="home">${ic('plus')} ${L('تحليل جديد','New analysis')}</button>`);
  lg.innerHTML=html`${raw(blank)}`;
 }
 const lh=$('#libhint');if(lh)lh.textContent=a.length?L(CNTn(a.length,'لعبة واحدة محفوظة · اضغط عليها لفتحها','لعبتان محفوظتان · اضغط على أي منهما لفتحها','# ألعاب محفوظة · اضغط على أي منها لفتحها','# لعبة محفوظة · اضغط على أي منها لفتحها'),`${a.length} saved ${a.length===1?'game':'games'} · click any one to open it again`):'';
 const cb=lg.querySelector('[data-libclear]');if(cb)cb.addEventListener('click',()=>{$('#lsrch').value='';renderLib();$('#lsrch').focus()});
 const mb=lg.querySelector('[data-libmore]');if(mb)mb.addEventListener('click',()=>{LIBWIN+=60;renderLib()});
 const nb=lg.querySelector('[data-newlib]');if(nb)nb.addEventListener('click',()=>askNewLibrary(nb));
 // The positions arrive after the rows: the list is readable first, then the cards fill in.
 fillThumbs()}

/* ---------- delete with five seconds to change your mind ----------
   The card goes at once, the file does not: the delete is committed when the bar runs out. Until
   then nothing has happened that cannot be undone by one click, which is the only honest way to
   offer a delete that cannot be undone afterwards. */
/** @type {{id:string, t:any}|null} */
let UNDO = null;
function libDelete(id) {
  const open = document.querySelector(`[data-open="${id}"]`);
  const found = open && open.closest('.lcard, .ro');
  const host = found instanceof window.HTMLElement ? found : null;
  if (host) host.style.display = 'none';
  const el = document.createElement('div');
  el.className = 'lundo';
  el.innerHTML = html`${raw(`<span class="sm">${L('حُذفت اللعبة','Game deleted')}</span><button type="button" class="bt sm" data-undo="1">${L('تراجع','Undo')}</button><i class="lundo-bar"></i>`)}`;
  document.body.appendChild(el);
  const drop = () => { try { el.remove(); } catch (e) { /* gone */ } };
  const commit = () => {
    if (!UNDO || UNDO.id !== id) return;
    UNDO = null; drop();
    store.del(id).then(() => { renderLib(); }).catch(() => { renderLib(); });
  };
  const t = setTimeout(commit, 5000);
  UNDO = { id, t };
  const undoBtn = el.querySelector('[data-undo]');
  if (undoBtn) undoBtn.addEventListener('click', () => {
    clearTimeout(t); UNDO = null; drop();
    if (host) host.style.display = '';
  });
}
// Capture phase, so the page's own two-step delete never sees a library card's delete.
document.addEventListener('click', e => {
  const hit = e.target instanceof window.Element ? e.target.closest('#lib [data-del]') : null;
  if (!(hit instanceof window.HTMLElement)) return;
  const b = hit;
  e.preventDefault(); e.stopPropagation();
  libDelete(b.dataset.del);
}, true);
// Arrows walk the cards, Enter opens, Delete asks - the list is a list, so it behaves like one.
document.addEventListener('keydown', e => {
  const view = document.getElementById('v-lib');
  if (!view || view.hidden) return;
  const t = e.target;
  if (t instanceof window.HTMLElement && (t.id === 'lsrch' || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const items = [...document.querySelectorAll('#lib [data-open]')].filter(el => el instanceof window.HTMLElement);
  if (!items.length) return;
  const act = document.activeElement;
  const i = act ? items.findIndex(el => el === act) : -1;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i <= 0 ? 0 : i - 1);
    items[n].focus();
  } else if (e.key === 'Enter' && i >= 0) {
    e.preventDefault(); items[i].click();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && i >= 0) {
    e.preventDefault(); libDelete(items[i].dataset.open);
  }
});
