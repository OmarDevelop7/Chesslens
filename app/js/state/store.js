// The page's state, in one place.
//
// SET, DB and AN are objects the page changes in place, so they are exported as they are: one
// object, many readers, no copy. The values that get replaced - the open game, the move the board
// is showing, the view and the tab - are exported as live bindings with a setter, because a
// module binding cannot be assigned from outside and a second copy would be a second owner.

/** The first run follows the system language. */
export const sysLang = () =>
  /^ar\b/i.test(String((navigator.languages && navigator.languages[0]) || navigator.language || '')) ? 'ar' : 'en';

// One theme, and it is the design's dark one: there is no light palette in 4.0 (design/PROMPT.md
// item 2), so there is nothing here to persist or to switch. The page is drawn dark by the
// data-theme attribute on <html> in index.html, which the legacy token layer reads.
/**
 * The level a machine gets when the user has not chosen one: Strong (index 2) from four cores up,
 * Balanced (index 1) below that, and Balanced on the in-page engine, which cannot afford the deeper
 * pass. A level the user picked is his and is returned untouched.
 * @param {boolean} native the desktop engine is the one running
 * @param {number} cores what the machine has
 * @param {boolean} chosen the user picked a level himself
 * @param {number} current the level on screen now
 * @returns {number}
 */
export const levelFor = (native, cores, chosen, current) => (chosen ? current : native && cores >= 4 ? 2 : 1);

// di: the analysis level, 1 = Balanced. diChosen: whether the user picked it himself; until he
// does, the level is resolved from the machine once the engine is known (see autoLevel in app.js).
// light: the Light switch - one thread, 128MB, the slowest analysis and the smallest footprint.
export const SET = { lang: sysLang(), motion: 'system', board: 'green', snd: true, vol: 0.7, di: 1, diChosen: false, light: false, engineProfile: 'balanced', me: { c: '', l: '' }, prof: null, recent: {}, acct: {}, searched: {}, cc: {} };

/**
 * A game as the page holds it: the PGN, the engine lines, the judgements and the header. Everything
 * here comes from JSON, so the fields the page reads are named and the rest is left open.
 * @typedef {{id:string, pgn:string, ev:any[][], pm:any[], meta?:Record<string,any>, [k:string]:any}} SavedGame
 */
/** @type {{games: SavedGame[], notice?:any, writable?:boolean, loaded?:boolean}} */
export const DB = { games: [] };

export const AN = { ar: [], sq: new Set() };

/** @type {null|import('../domain/pgn.js').Game} */
export let P = null;        // the open game: positions, moves and header
export let cur = 0;         // the move the board is showing
export let VIEW = 'home';   // the view on screen
export let TAB = 'sum';     // the game view's open tab

export const setGame = g => { P = g; };
export const setCur = n => { cur = n; };
export const setView = v => { VIEW = v; };
export const setTabValue = n => { TAB = n; };

// The game on screen: its judgements, the line the board is on, and the panel's own switches.
export let EV = null;          // the engine's lines, one array per position
export let R = null;           // one judgement per move
export let RT = null;          // the retry-the-mistakes run
export let LN = null;          // the line the arrow overlay is showing
export let vr = null;          // the variation the reader is browsing
export let flip = false;       // is the board turned round
export let MS = 'both';        // whose mistakes the panel lists
export let CF = null;          // the confirmation the panel is asking for
export let DEPTH = 16;         // the search depth the user picked
export let ISITE = 'c';        // which import site the panel is on
export let IG = [];            // the games an import brought back

export const setEV = v => { EV = v; };
export const setRows = v => { R = v; };
export const setRetry = v => { RT = v; };
export const setLine = v => { LN = v; };
export const setViewRow = v => { vr = v; };
export const setFlip = v => { flip = v; };
export const setMineSide = v => { MS = v; };
export const setConfirm = v => { CF = v; };
export const setDepth = v => { DEPTH = v; };
export const setSite = v => { ISITE = v; };
export const setImportGames = v => { IG = v; };

// What went wrong while the page was working. A list rather than a value: the page pushes to it
// and clears it at the start of each analysis, and every layer reports into the same place.
export const ERRS = [];
