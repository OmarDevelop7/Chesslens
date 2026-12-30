// The library: the games and the settings, kept by the server, with the in-memory copy the screens
// read. put and putMany change the copy first and put it back if the server refuses, so a screen
// cannot show a game that was not saved. del, set and wipe change the copy only after the server
// has accepted, so there is nothing to put back.

import { api, apiRaw } from './api.js';
import { DB, SET, ERRS } from '../state/store.js';
import { L } from '../i18n/index.js';
import { toast } from '../ui/toast.js';
import { desc } from '../util/errors.js';

export const store={
 async load(){try{const j=await api('/api/store');DB.games=j.games||[];const saved=j.settings||{};Object.assign(SET,saved);
  // A saved level other than the old default was a deliberate choice and is kept. The old default
  // (1 = Balanced) cannot be told apart from "never chosen", so it is resolved from the machine
  // once the engine is known, which is where the deeper default comes from.
  SET.diChosen=saved.di!==undefined&&saved.di!==1;DB.notice=j.notice||null;DB.writable=j.writable!==false}catch(e){ERRS.push('store: '+desc(e))}DB.loaded=true},
 async put(e){const before=DB.games;DB.games=[e,...DB.games.filter(x=>x.id!==e.id)];
  try{await api('/api/game',{method:'PUT',body:JSON.stringify(e)})}catch(x){DB.games=before;toast(L('تعذّر الحفظ','Could not save'));throw x}},
 // opt.quiet: a restore tries a batch first and writes the games one at a time if it is refused, so
 // a toast here announced a failure that the next line was about to repair.
 async putMany(list,opt){const seen=new Set();list=list.filter(g=>!seen.has(g.id)&&(seen.add(g.id),true));const ids=seen;const before=DB.games;DB.games=[...list,...DB.games.filter(x=>!ids.has(x.id))];
  try{await api('/api/games',{method:'PUT',body:JSON.stringify(list)})}catch(x){DB.games=before;if(!(opt&&opt.quiet))toast(L('تعذّر الحفظ','Could not save'));throw x}return list.length},
 async del(id){try{await api('/api/game?id='+encodeURIComponent(id),{method:'DELETE'})}catch(e){toast(L('تعذّر الحذف','Could not delete'));throw e}DB.games=DB.games.filter(x=>x.id!==id)},
 async set(){try{await api('/api/settings',{method:'PUT',body:JSON.stringify(SET)})}catch(e){toast(L('تعذّر حفظ الإعدادات','Could not save settings'));throw e}},
 // The way forward when this machine cannot open the key: the library is moved into a folder
 // beside itself and an empty one starts here. Nothing is deleted.
 async previewSetAside(){const j=await api('/api/library/set-aside');return {aside:j.aside||'',asidePath:j.asidePath||''}},
 async setAside(){const j=await api('/api/library/set-aside',{method:'POST',body:'{}'});return {aside:j.aside||'',asidePath:j.asidePath||''}},
 // The server refuses a wipe that does not carry {"confirm":"WIPE"} - and this sent '{}', so
  // "Delete all games" could never have worked: every press ended in "Could not delete". The word
  // the reader types in the dialog is checked here and again on the server.
  async wipe(){try{await api('/api/wipe',{method:'POST',body:JSON.stringify({confirm:'WIPE'})})}catch(e){toast(L('تعذّر المسح','Could not delete'));throw e}DB.games=[]},
 // The backup goes straight from the socket into a Blob. Parsing it and stringifying it again held
 // the whole library in the page three times over (text, objects, text again), which at 5,000 games
 // was most of a weak PC's memory; this holds it once, and only the last few bytes are read, for
 // the number of games the server could not read.
 async exportFile(){
  const r=await apiRaw('/api/export'),parts=[],reader=r.body&&r.body.getReader();
  if(!reader)throw new Error('the backup came back with no body');
  let bytes=0,tail=new Uint8Array(0);
  for(;;){const {done,value}=await reader.read();if(done)break;parts.push(value);bytes+=value.length;
   // Keep only the end of what has arrived: the count is the last field, and reading the rest of
   // the body as text here would undo what streaming it was for.
   tail=value.length>=TAIL?value.slice(value.length-TAIL):join(tail,value).slice(-TAIL)}
  // The file holds the games array and nothing else, exactly as it did when the whole backup was
  // built in one piece: the server says where the array starts, and it ends at the last ] in the
  // body (nothing after it is an array).
  const start=Number(r.headers.get('x-cl-export-start')||0);
  let end=-1;for(let i=tail.length-1;i>=0;i--)if(tail[i]===0x5d){end=bytes-tail.length+i;break}
  if(!(start>=0&&end>=start))throw new Error('the backup came back incomplete');
  const m=/"skipped":(\d+)\}/.exec(new TextDecoder().decode(tail)),skipped=m?Number(m[1]):0;
  return{blob:new Blob(parts,{type:'application/json'}).slice(start,end+1),skipped,n:DB.games.length-skipped}}}

// How much of the end of the body is kept for the count: far more than the field needs, and far
// less than the body.
const TAIL=512;

// The two pieces of the tail window, in the order they arrived.
function join(a,b){const out=new Uint8Array(a.length+b.length);out.set(a);out.set(b,a.length);return out}
