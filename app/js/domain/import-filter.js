// The rules behind the import screen's search and filters, kept out of the view so a test can hold
// them: the screen is DOM and state, these are just the answers to "does this game match".
//
// The search reads the opponent's name and the opening. The filters read the time class and the
// result from the reader's side. They combine, and nothing here fetches anything.

export const TC_KEYS = ['bullet', 'blitz', 'rapid', 'classical', 'daily'];

/** The class a number of minutes belongs to: under 3 bullet, under 10 blitz, under 30 rapid. */
const classOfMinutes = m => (m < 3 ? 'bullet' : m < 10 ? 'blitz' : m < 30 ? 'rapid' : 'classical');

/**
 * The time class of one game, as the filter names it: the site's own `cls` when it sent one, else
 * read from the time control text the importer builds ("3+2", "30s", "Daily", "1/86400").
 * @param {any} g
 * @returns {string}
 */
export function tcOf(g) {
  const c = String((g && g.cls) || '').toLowerCase();
  if (TC_KEYS.indexOf(c) >= 0) return c;
  const t = String((g && g.tc) || '').toLowerCase();
  if (/daily|\/|day/.test(t)) return 'daily';
  const m = /^(\d+(?:\.\d+)?)/.exec(t);
  if (!m) return '';
  const n = parseFloat(m[1]);
  return classOfMinutes(/s$/.test(t) && !/min/.test(t) ? n / 60 : n);
}

/**
 * The result of one game from the reader's side: w, l, d, or '' when it is not their game or the
 * game has no result yet.
 * @param {any} g
 * @returns {string}
 */
export function resOf(g) {
  if (!g) return '';
  if (g.res === '1/2-1/2') return 'd';
  if (!g.me || g.res === '*') return '';
  return (g.res === '1-0') === (g.me === 'w') ? 'w' : 'l';
}

const oppOf = g => ((g.me === 'w' ? g.b : g.me === 'b' ? g.w : g.b) || {});
const matchesText = (g, t) =>
  !t || String(oppOf(g).n || '').toLowerCase().includes(t) || String(g.open || '').toLowerCase().includes(t);
const matchesChips = (g, tc, res) => (!tc || tc === 'all' || tcOf(g) === tc) && (!res || res === 'all' || resOf(g) === res);

/**
 * The games that match the search and the filters.
 * @param {any[]} games
 * @param {string} q the search text: opponent name or opening
 * @param {string} tc 'all' or one of TC_KEYS
 * @param {string} res 'all', 'w', 'l' or 'd'
 * @returns {any[]}
 */
export function filterImport(games, q, tc, res) {
  const t = String(q || '').trim().toLowerCase();
  return (games || []).filter(g => matchesChips(g, tc, res) && matchesText(g, t));
}

/**
 * How many moves a PGN holds, read from the movetext and never from the tags.
 *
 * The import card counted `\d+\.` over the whole PGN, and a tag carries both a number and a full
 * stop: chess.com writes [Date "2026.12.23"] and an [ECOUrl "...-Giuoco-Piano-4.d3"], so every card
 * from chess.com printed two or three more moves than the game had. The tags come out first, and
 * what is left is the move numbers, one per move.
 * @param {string} pgn
 * @returns {number}
 */
export const moveCount = pgn => {
  const body = String(pgn || '').replace(/\[[^\]]*\]/g, ' ');
  return (body.match(/\d+\./g) || []).length;
};

/**
 * The key a row carries to say which game it is: the game's own url, not its place in the list.
 * The list on screen is a filtered slice of the imported games, so a row's position among the rows
 * is not its position among the games - with any search text or chip active, row 0 is some other
 * game. Reading the row by position analysed a game the reader was not looking at.
 * @param {any} g
 * @returns {string}
 */
export const rowKey = g => String((g && g.url) || '');

/**
 * The game a row stands for, found by that key.
 * @param {any[]} games the imported games, unfiltered
 * @param {string} key what rowKey wrote on the row
 * @returns {any|null}
 */
export const rowGame = (games, key) => (games || []).find(g => rowKey(g) === key) || null;
