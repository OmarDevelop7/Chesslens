// The library: the games and the settings, kept by the server, with the in-memory copy the screens
// read. put and putMany change the copy first and put it back if the server refuses, so a screen
// cannot show a game that was not saved. del, set and wipe change the copy only after the server
// has accepted, so there is nothing to put back.

import { api } from './api.js';
import { DB, SET, ERRS } from '../state/store.js';
import { L } from '../i18n/index.js';
import { toast } from '../ui/toast.js';
import { desc } from '../util/errors.js';

export const store={
 async load(){try{const j=await api('/api/store');DB.games=j.games||[];Object.assign(SET,j.settings||{});DB.notice=j.notice||null;DB.writable=j.writable!==false}catch(e){ERRS.push('store: '+desc(e))}},
 async put(e){const before=DB.games;DB.games=[e,...DB.games.filter(x=>x.id!==e.id)];
  try{await api('/api/game',{method:'PUT',body:JSON.stringify(e)})}catch(x){DB.games=before;toast(L('تعذّر الحفظ','Could not save'));throw x}},
 async putMany(list){const seen=new Set();list=list.filter(g=>!seen.has(g.id)&&(seen.add(g.id),true));const ids=seen;const before=DB.games;DB.games=[...list,...DB.games.filter(x=>!ids.has(x.id))];
  try{await api('/api/games',{method:'PUT',body:JSON.stringify(list)})}catch(x){DB.games=before;toast(L('تعذّر الحفظ','Could not save'));throw x}return list.length},
 async del(id){try{await api('/api/game?id='+encodeURIComponent(id),{method:'DELETE'})}catch(e){toast(L('تعذّر الحذف','Could not delete'));throw e}DB.games=DB.games.filter(x=>x.id!==id)},
 async set(){try{await api('/api/settings',{method:'PUT',body:JSON.stringify(SET)})}catch(e){toast(L('تعذّر حفظ الإعدادات','Could not save settings'));throw e}},
 async wipe(){try{await api('/api/wipe',{method:'POST',body:'{}'})}catch(e){toast(L('تعذّر المسح','Could not delete'));throw e}DB.games=[]},
 async exportAll(){const j=await api('/api/export');return {games:Array.isArray(j.games)?j.games:[],skipped:j.skipped||0}}}
