// Every user-facing string the page shows, and the one function that picks the language.
// The tables hold pairs, [Arabic, English]; nothing here touches the DOM or the app's state, so
// a screen module can name its own strings without importing the screen that draws it.

// The language the page is currently drawn in. app.js owns the setting (SET.lang) and tells this
// module when it changes, so there is still one owner for the value.
export let lang = 'en';
export const setLang = v => {
  lang = v === 'ar' ? 'ar' : 'en';
};
export const L = (ar, en) => (lang === 'ar' ? ar : en);

export const D = {
  nav_an: ['الرئيسية', 'Home'],
  nav_game: ['اللعبة', 'Game'],
  nav_bd: ['لوحة حرة', 'Free board'],
  st_sub: ['حساباتك والألعاب التي حللتها هنا', 'Your accounts and the games you analyzed here'],
  bd_sub: ['جرّب أوضاعًا ونقلات دون لعبة محفوظة.', 'Try positions and moves without a saved game.'],
  lib_sub: ['كل تحليل يُحفظ تلقائيًا على جهازك.', 'Every analysis is saved automatically on your device.'],
  nav_lib: ['المكتبة', 'Library'],
  nav_st: ['إحصائيات', 'Stats'],
  nav_set: ['الإعدادات', 'Settings'],
  h_title: ['استيراد لعبة', 'Import a game'],
  h_sub: ['اسحب ألعابك من حسابك، أو الصق PGN أو ارفع ملف.', 'Pull your games from your account, paste a PGN, or upload a file.'],
  imp_t: ['استيراد ألعاب', 'Import games'],
  imp_hint: ['احصل على ألعابك العامة من الموقع. يُحفظ اسم المستخدم.', 'Fetches your public games. The username is remembered.'],
  imp_ph: ['اسم المستخدم', 'Username'],
  imp_go: ['احصل على ألعابي', 'Fetch games'],
  pgn_t: ['الصق PGN', 'Paste PGN'],
  pgn_ph: ['الصق PGN هنا…', 'Paste your PGN here…'],
  pgn_up: ['رفع ملف', 'Upload file'],
  pgn_file: ['PGN / ملف', 'PGN / File'],
  go: ['حلّل اللعبة', 'Analyze game'],
  // The analyse button says what the level beside it is about to spend. One label per level, in the
  // same register as the level's own name, and no level promises more than it does: the quick level
  // is 18 plies on a 0.6s cap, so its words say quick rather than deep.
  go_fast: ['حلّل سريعًا', 'Analyze fast'],
  go_bal: ['حلّل متوازن', 'Analyze balanced'],
  go_strong: ['حلّل بقوة', 'Analyze strong'],
  go_max: ['حلّل بأقصى قوة', 'Analyze max'],
  recent: ['آخر تحليلاتك', 'Recent analyses'],
  tab_sum: ['ملخص', 'Summary'],
  tab_mv: ['الحركات', 'Moves'],
  tab_mis: ['الأخطاء', 'Mistakes'],
  tab_tl: ['أدوات', 'Tools'],
  t_first: ['البداية', 'Start'],
  t_prev: ['السابق', 'Previous'],
  t_next: ['التالي', 'Next'],
  t_last: ['النهاية', 'End'],
  t_flip: ['اقلب الرقعة', 'Flip board'],
  t_snd: ['الصوت', 'Sound'],
  lib_srch: ['ابحث بالاسم أو الافتتاحية…', 'Search by name or opening…'],
  pgn_hint: ['الصق لعبة واحدة في كل مرة. الملف الذي يحوي أكثر من لعبة سيُرفض.', 'Paste one game at a time. A file that holds more than one game is refused.'],
  stop: ['إلغاء', 'Cancel'],
  w_min: ['تصغير', 'Minimize'],
  w_max: ['تكبير', 'Maximize'],
  w_close: ['إغلاق', 'Close']
};

// Arabic counts a noun four ways and agrees the adjective with it: one, two, three to ten, then
// eleven and up. One template with the number dropped in reads as broken Arabic at three of the
// four, so every counted string names all four forms.
export const CNTn = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? few.replace('#', n) : many.replace('#', n));
// "Show 60 more of 200". The counted noun agrees with the number, so it goes through CNTn like
// every other counted string instead of standing a bare numeral in front of it.
export const moreOf = (n, total) =>
  L('اعرض ' + CNTn(n, 'لعبة أخرى', 'لعبتين أخريين', '# ألعاب أخرى', '# لعبة أخرى') + ' من ' + total, 'Show ' + n + ' more of ' + total);

/** "3 games" / "لعبة واحدة" - the counted game, in the forms each language needs. */
export const GAMES = n => L(CNTn(n, 'لعبة واحدة', 'لعبتين', '# ألعاب', '# لعبة'), n + ' game' + (n === 1 ? '' : 's'));
