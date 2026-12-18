// The page's state, in one place.
//
// SET, DB and AN are objects the page changes in place, so they are exported as they are: one
// object, many readers, no copy. The values that get replaced - the open game, the move the board
// is showing, the view and the tab - are exported as live bindings with a setter, because a
// module binding cannot be assigned from outside and a second copy would be a second owner.

/** The first run follows the system language. */
export const sysLang = () =>
  /^ar\b/i.test(String((navigator.languages && navigator.languages[0]) || navigator.language || '')) ? 'ar' : 'en';

export const SET = { lang: sysLang(), theme: 'light', board: 'green', snd: true, vol: 0.7, di: 1, me: { c: '', l: '' }, prof: null, recent: {}, acct: {} };

export const DB = { games: [] };

export const AN = { ar: [], sq: new Set() };

export let P = null;        // the open game: positions, moves and header
export let cur = 0;         // the move the board is showing
export let VIEW = 'home';   // the view on screen
export let TAB = 'sum';     // the game view's open tab

export const setGame = g => { P = g; };
export const setCur = n => { cur = n; };
export const setView = v => { VIEW = v; };
export const setTabValue = n => { TAB = n; };
