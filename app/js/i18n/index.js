// Every user-facing string the page shows, and the one function that picks the language.
// The tables hold pairs, [Arabic, English]; nothing here touches the DOM or the app's state, so
// a screen module can name its own strings without importing the screen that draws it.

// The language the page is currently drawn in. app.js owns the setting (SET.lang) and tells this
// module when it changes, so there is still one owner for the value.
export let lang = 'en';
export const setLang = v => { lang = v === 'ar' ? 'ar' : 'en'; };
export const L = (ar, en) => (lang === 'ar' ? ar : en);

export const D={nav_an:['الرئيسية','Home'],nav_game:['اللعبة','Game'],nav_bd:['لوحة حرة','Free board'],st_sub:['حسابيك والألعاب اللي حللتها هنا','Your accounts and the games you analyzed here'],bd_sub:['جرّب أوضاعًا ونقلات من غير لعبة محفوظة.','Try positions and moves without a saved game.'],lib_sub:['كل تحليل يُحفظ تلقائيًا على جهازك.','Every analysis is saved automatically on your device.'],nav_lib:['المكتبة','Library'],nav_st:['إحصائيات','Stats'],nav_set:['الإعدادات','Settings'],
h_title:['استيراد لعبة','Import a game'],h_sub:['اسحب ألعابك من حسابك، أو الصق PGN أو ارفع ملف.','Pull your games from your account, paste a PGN, or upload a file.'],
imp_t:['استيراد ألعاب','Import games'],imp_hint:['احصل على ألعابك العامة من الموقع. يُحفظ اسم المستخدم.','Fetches your public games. The username is remembered.'],imp_ph:['اسم المستخدم','Username'],imp_go:['احصل على ألعابي','Fetch games'],
pgn_t:['الصق PGN','Paste PGN'],pgn_ph:['الصق PGN هنا…','Paste your PGN here…'],pgn_up:['رفع ملف','Upload file'],pgn_file:['PGN / ملف','PGN / File'],go:['حلّل اللعبة','Analyze game'],
recent:['آخر تحليلاتك','Recent analyses'],tab_sum:['ملخص','Summary'],tab_mv:['الحركات','Moves'],tab_mis:['الأخطاء','Mistakes'],tab_tl:['أدوات','Tools'],
t_first:['البداية','Start'],t_prev:['السابق','Previous'],t_next:['التالي','Next'],t_last:['النهاية','End'],t_flip:['اقلب الرقعة','Flip board'],t_snd:['الصوت','Sound'],lib_srch:['ابحث بالاسم أو الافتتاحية…','Search by name or opening…'],pgn_hint:['الصق لعبة واحدة، أو ملف PGN يحتوي على عدة ألعاب (من Chess.com أو Lichess) ثم اختر منها.','Paste one game, or a whole PGN file with many games (Chess.com / Lichess) and pick one.'],stop:['إلغاء','Cancel'],w_min:['تصغير','Minimize'],w_max:['تكبير','Maximize'],w_close:['إغلاق','Close']};
