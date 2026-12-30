// The settings screen: the design's groups, the board colours, the depth picker, the light switch,
// the accounts, and the two things that touch the whole library - the backup and the restore. Its
// state is the page's settings object; the pieces of app.js it cannot import (the depth list the
// engine knows, the restore dialog, the recent shelf, whether the machine has a credential store)
// come through the hook app.js wires at boot.

import { SET, DB, VIEW } from '../state/store.js';
import { L, CNTn, GAMES } from '../i18n/index.js';
import { $, esc, html, raw } from '../ui/dom.js';
import { chev } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { store } from '../services/library-store.js';
import { goodGames, restoreGames } from '../services/backup.js';
import { renderLib } from './library.js';

const hooks = {
  depths: () => [],
  dlgRestore: () => {},
  renderRecent: () => {},
  renderAbout: () => {},
  fitPage: () => {},
  engineType: () => '',
  version: () => '',
  isSecure: () => false,
  keyState: () => /** @type {any} */ (null)
};
/** app.js gives the screen the pieces of itself it cannot import. */
export const wireSettings = h => Object.assign(hooks, h);

/* The warning about a key that sits on the disk unprotected.
   It is shown beside the protection status, and only while that is what the library has. A machine
   with no credential store is a normal condition, but it is also the one condition where the
   encryption does less than a reader would assume, so it is said in full rather than in a footnote:
   what the cipher is, what protects the key, and what that means if someone reaches the files. A
   credential store that was there and did not take the key is a different sentence on top of it -
   a fault that can be fixed must not read like the normal case. */
function keyWarn(){
 const k = hooks.keyState && hooks.keyState();
 if(!k || k.form !== 'raw') return '';
 const failed = !!k.migration && k.migration !== 'no-store' && k.migration !== 'migrated';
 return `<div class="ro t2" id="keywarn"><div class="fx"><div style="color:#FF9F0A;font-weight:600">${L('حماية المفتاح محدودة','Limited key protection')}</div>
   <div class="sm" style="line-height:1.7;margin-top:4px">${L('مكتبة ChessLens تستخدم تشفير AES-256-GCM، لكن مفتاح التشفير محفوظ على الجهاز دون حماية بواسطة نظام إدارة بيانات الاعتماد.','ChessLens encrypts the library with AES-256-GCM, but the encryption key is stored on this device without protection from the system credential store.')}</div>
   <div class="sm" style="line-height:1.7;margin-top:4px">${L('إذا تمكن شخص من الوصول إلى ملفات المكتبة ومفتاحها، فقد يستطيع قراءة بيانات اللعبة.','If someone can reach both the library files and its key, they may be able to read your game data.')}</div>
   <div class="sm n" dir="ltr" style="margin-top:6px">${L('حالة التخزين','Storage state')}: Raw Key Storage</div>
   ${failed?`<div class="sm" style="line-height:1.7;margin-top:6px">${L('يوجد نظام إدارة بيانات اعتماد على هذا الجهاز لكنه لم يتمكن من حماية المفتاح ('+k.migration+').','A system credential store is present on this device but could not protect the key ('+k.migration+').')}</div>`:''}
  </div></div>`;
}

/* ---------- settings ---------- */
export function renderSet(){
 /* Settings, built from the design's groups: General, Board & sound, Engine, My accounts on the
    left; Data and About on the right. Every control here reads or writes the same SET keys the
    old screen did, so nothing about saving changed - only the shape of the screen. */
 const D2=hooks.depths(),DN=[L('سريع','Fast'),L('متوازن','Balanced'),L('قوي','Strong'),L('أقصى','Max')];
 const di=Math.max(0,Math.min(SET.di|0,D2.length-1));
 const n=DB.games.length;
 // Every file is sealed with AES-256-GCM whether or not the machine has a credential store; what
 // the store changes is whether the 32-byte key is protected by the OS or sits in a file. Saying
 // "unencrypted" here was not true, and a security claim in the UI has to be literally true.
 const libLine=hooks.isSecure()?L('محفوظة على جهازك ومشفّرة، ومفتاحها محفوظ في خزنة مفاتيح النظام.','On your device, encrypted, with its key held by the system credential store.')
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
 $('#setc').innerHTML=html`${raw(`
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
     (hooks.engineType()&&!/جارٍ|starting/i.test(hooks.engineType())
       ?row(`<span class="fx">${L('المحرك','Engine')}</span><span class="mu n">${esc(hooks.engineType())}</span>`,'t2')
       :row(`<span class="fx"><span class="st-dot"></span>${L('جارٍ تشغيل المحرك…','The engine is starting…')}</span><span class="mu">${L('جارٍ التشغيل','Starting')}</span>`,'t2'))+
     // The Light switch says what it costs, not only what it saves: one thread and 128MB is the
     // smallest footprint the app can analyse in, and the slowest analysis it can do.
     // F08 shipped a stored engine profile that no screen could write: eco and max existed in the
     // server and nowhere else. Max is the one worth a control - eco is the Light switch below it -
     // and it takes effect on the next analysis, the same as the switch does.
     row(`<div class="fx"><div>${L('أقصى أداء للمحرك','Maximum engine effort')}</div><div class="sm">${L('كل أنوية الجهاز على الوضع الواحد، بنفس ميزانية الذاكرة. أعمق تحليل وأبطأه. يطبَّق من التحليل التالي.','Every core on one position, inside the same memory budget. The deepest analysis, and the slowest. Applies from the next analysis.')}</div></div><span class="ctl"><button type="button" class="sw${SET.engineProfile==='max'?' on':''}" role="switch" aria-checked="${SET.engineProfile==='max'?'true':'false'}" aria-label="${L('أقصى أداء للمحرك','Maximum engine effort')}" data-set="engprof:${SET.engineProfile==='max'?'balanced':'max'}"></button></span>`,'t2')+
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
     row(`<button type="button" class="bt btw" data-set="export:1">${L('نسخة احتياطية','Back up')}</button><button type="button" class="bt btw" data-set="restore:1">${L('استعادة','Restore')}</button><input type="file" id="rfile" accept=".json,application/json" hidden>`)+
     row(`<div class="fx"><div>${L('حذف كل الألعاب','Delete all games')}</div><div class="sm">${L('يحذف كل لعبة وكل تحليل على هذا الجهاز. لا يمكن التراجع.','Removes every game and analysis on this device. This cannot be undone.')}</div></div><button type="button" class="bt danger" data-set="wipe:1">${L('احذف الكل','Delete all')}</button>`))}

   ${grp(L('عن التطبيق','About'),
     row(`<span class="fx">${L('الإصدار','Version')}</span><span class="mu n">${hooks.version()}</span>`)+
     `<details class="ro disc"><summary>${L('التراخيص ومكوّنات الطرف الثالث','Licenses &amp; third-party components')}</summary>
       <div class="disc-body">Stockfish (GPLv3) · chess.js (BSD) · Staunty pieces by sadsnake1 (CC BY-NC-SA 4.0) · Lichess openings (CC0) · Lucide icons (ISC) · Inter &amp; Vazirmatn (OFL)<br>${L('غير تابع لـ Chess.com أو Lichess.','Not affiliated with Chess.com or Lichess.')}</div></details>
      ${/* The shortcuts used to live behind a disclosure, so the only way to read the documented
           keys was to open one - and the two that mattered most were the two listed first. The list
           is part of the card now and reads without a click. */''}
      ${/* The connection check belongs to the same question as the import error box: when a fetch
           fails, the reader wants to know whether this machine can reach the hosts at all. It shipped
           in 4.2.1 and was dropped by accident in the motion pass; the two requests it makes go
           through the server's own net layer, which is the only answer that counts. */''}
      <div class="ro"><span class="fx">${L('الاتصال','Connection')}</span><button type="button" class="bt" id="netchk" data-set="netcheck:1">${L('افحص الاتصال','Connection check')}</button></div>
      <div class="ro" id="netchkout" hidden><span class="sm" id="netchktxt" dir="ltr"></span></div>
      <div class="ro kbhead"><span class="fx">${L('اختصارات لوحة المفاتيح','Keyboard shortcuts')}</span></div>
      <div class="ro kbrow"><div class="disc-body">${kb.map(([k,d])=>`<div class="kb"><kbd>${k}</kbd><span>${d}</span></div>`).join('')}<div class="kb"><span class="sm">${L('على ماك استخدم Cmd بدلًا من Ctrl.','On macOS use Cmd instead of Ctrl.')}</span></div></div></div>`+
     /* The key tester: press a key and see what the page received and what it did with it. It is the
        one way to tell "the shortcut does not work" apart from "the keyboard is not reaching us",
        which is the difference between a bug in the app and a bug in the layout or the OS. The list
        is drawn by app.js, which is where the key handling and the log live. */
     row(`<span class="fx">${L('فاحص المفاتيح','Key tester')}</span><button type="button" class="bt" id="ktbtn" data-set="keytest:1">${L('ابدأ','Start')}</button>`)+
     `<div class="ro" id="ktout" hidden></div>`+
     row(`<span class="sm">${L('ChessLens يعمل على جهازك. ألعابك وتحليلاتك لا تُرسل إلى أي مكان.','ChessLens runs on your device. Your games and analysis are not sent anywhere.')}</span>`,'t2')+
     row(`<span class="sm">${libLine}</span>`,'t2')+
     // Directly under the sentence that says how the library is protected, because it is the rest
     // of that sentence: what protects the key, and what that costs if the files are reached.
     keyWarn()+
     `<div class="ro t2" id="aboutgrp"></div>`)}

  </div>
 </div>`)}`;
 const rf=$('#rfile');if(rf)rf.addEventListener('change',restoreBackup);
 // renderSet rewrites the whole card, so the About block (and the signature inside it) has to
 // be put back every time or it disappears after any settings change.
 hooks.renderAbout();hooks.fitPage()}
/* restore a backup made with the Backup button: keep every game that has an id, a PGN and evaluations */
/* The file is parsed whole, in this window: f.text() and then JSON.parse, which holds the text and
   the objects it becomes at the same time. 150MB was a ceiling the machine could not carry - the
   text alone is 150MB, the parse doubles it, and the games are then copied again for the store. The
   ceiling is now the largest backup a 4GB machine can parse without swapping, and the message says
   what it is, so a file that is too large is a sentence the reader can act on rather than a window
   that stops answering. */
const RESTORE_MAX=60000000;
export async function restoreBackup(e){const f=e.target.files[0];e.target.value='';
 if(!f||f.size>RESTORE_MAX){toast(L('الملف أكبر من 60 ميجابايت. قسّمه إلى نسختين أو استخدم نسخة أصغر.','That file is over 60 MB. Split it into two backups, or use a smaller one.'));return}
 let arr;try{arr=JSON.parse(await f.text())}catch(x){toast(L('الملف ليس نسخة احتياطية صالحة','Not a valid ChessLens backup'));return}
 if(!Array.isArray(arr)){toast(L('الملف ليس نسخة احتياطية صالحة','Not a valid ChessLens backup'));return}
 const {good}=goodGames(arr);
 if(!good.length){toast(L('لا توجد ألعاب صالحة في الملف','No valid games in that file'));return}
 hooks.dlgRestore(f.name,good.length,()=>applyRestore(good,arr.length))}
/* The write half, run from the restore dialog once the file and its contents have been shown. */
async function applyRestore(good,total){
 const {saved:n,failed,ids:want}=await restoreGames(good,store);
 hooks.renderRecent();if(VIEW==='set')renderSet();if(VIEW==='lib')renderLib();
 // Report what is actually in the library, not how many writes returned 200: the two were
 // different numbers, and the message said the bigger one.
 const kept=DB.games.filter(g=>want.has(g.id)).length;
 const bad=failed+(n-kept);
 if(!n)toast(L('لا توجد ألعاب صالحة في الملف','No valid games in that file'));
 else if(bad)toast(L(`تم استرجاع ${GAMES(kept)} من ${GAMES(total)}، وتعذّر استرجاع ${GAMES(bad)}.`,'Restored '+kept+' of '+total+', skipped '+bad));
 else toast(L(`تم استرجاع ${GAMES(kept)}.`,'Restored '+kept+' game'+(kept===1?'':'s')))}
export async function exportBackup(){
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
