// What a backup file is, and how a restore writes it back.
//
// Both halves lived inside app.js, where nothing could test them without a window: the backup file
// is the user's only copy of their games, so the rules for accepting one and the shape of the write
// are worth testing on their own. The page keeps the dialogs, the toasts and the re-render.

/**
 * A backup entry is only accepted if the app can render it: an id, a PGN, a numeric accuracy, and
 * one evaluation per position (a short ev array makes the board throw when you open it).
 * @param {any} g
 * @returns {boolean}
 */
export function backupGameOk(g) {
  if (!g || typeof g.id !== 'string' || !/^[a-z0-9]{1,16}$/.test(g.id)) return false;
  if (typeof g.pgn !== 'string' || !g.pgn.length || g.pgn.length > 300000) return false;
  // A game whose analysis judged one side and not the other stores null for the side it could not
  // judge, and that is a real record: it must restore. A number or null is accepted per side; a
  // missing value is not, because that is a shape this app never writes.
  const acc = g.S;
  const side = v => v === null || isFinite(v);
  const accOk = typeof acc === 'number' ? isFinite(acc) : !!(acc && typeof acc === 'object' && side(acc.aw) && side(acc.ab));
  if (!accOk) return false;
  if (!Array.isArray(g.ev) || g.ev.length < 2 || g.ev.length > 1000) return false;
  if (!g.ev.every(a => Array.isArray(a) && a.length && a[0] && typeof a[0].cp === 'number')) return false;
  const Chess = /** @type {any} */ (globalThis).Chess;
  try {
    const c = new Chess();
    if (!c.load_pgn(g.pgn, { sloppy: true })) return false;
    return g.ev.length === c.history().length + 1;
  } catch (e) { return false; }
}

/**
 * The entries a restore will write, and how many were left out.
 * @param {any} arr
 * @returns {{good:any[], skipped:number}}
 */
export function goodGames(arr) {
  const good = [];
  let skipped = 0;
  for (const g of Array.isArray(arr) ? arr : []) { if (backupGameOk(g)) good.push(g); else skipped++; }
  return { good, skipped };
}

// One number for a restore request, not three that have to agree by luck. The server refuses a
// body over 24MB (MAX_GAMES_BODY in src/server/routes/library.js) and the page refuses a file over
// 60MB (RESTORE_MAX in views/settings.js). A batch used to be a flat 100 games, which on heavy ones
// - a 300KB PGN with an evaluation per position - is well over the server's ceiling: the request
// was refused, every game in it was written again one at a time, and the reader saw "Could not
// save" for a restore that then succeeded. A third of the ceiling leaves room for the JSON around
// the games and for text that is more than one byte a character.
export const BATCH_BYTES = 8000000;
export const BATCH_GAMES = 100;

/**
 * Write the games back. One request per game was far too many, and one request for a 50MB file is
 * a spike, so they go in batches: at most BATCH_GAMES of them and at most BATCH_BYTES of their
 * JSON, whichever comes first. A batch that fails falls back to game by game, so one bad entry
 * cannot cost the rest.
 * @param {any[]} good
 * @param {{putMany:Function, put:Function}} store
 * @param {number} [batch]
 * @param {number} [budget]
 * @returns {Promise<{saved:number, failed:number, ids:Set<string>}>}
 */
/**
 * The next batch: at most `batch` games and at most `budget` characters of their JSON, whichever
 * comes first. A single game heavier than the budget still goes, alone - refusing to send it would
 * lose it - which is why the size check only ends a batch that has something in it.
 * @param {any[]} good
 * @param {number} from
 * @param {number} batch
 * @param {number} budget
 * @returns {any[]}
 */
function nextBatch(good, from, batch, budget) {
  const part = [];
  let bytes = 0;
  while (from + part.length < good.length && part.length < batch) {
    // The length of the text this game will put in the request. It is measured rather than guessed,
    // because a PGN and its evaluations are the whole of the weight and neither has a size the game
    // carries on its own.
    const size = JSON.stringify(good[from + part.length]).length;
    if (part.length && bytes + size > budget) break;
    bytes += size;
    part.push(good[from + part.length]);
  }
  return part;
}

export async function restoreGames(good, store, batch = BATCH_GAMES, budget = BATCH_BYTES) {
  let saved = 0, failed = 0;
  const ids = new Set();
  for (let i = 0; i < good.length; ) {
    const part = nextBatch(good, i, batch, budget);
    i += part.length;
    try {
      // Quiet: a batch the reader is about to have retried game by game is not a failure to report.
      // The per-game attempt that follows reports the ones that really fail.
      await store.putMany(part, { quiet: true });
      for (const g of part) ids.add(g.id);
      saved += part.length;
    } catch (x) {
      for (const g of part) {
        try { await store.put(g); ids.add(g.id); saved++; } catch (y) { failed++; }
      }
    }
  }
  return { saved, failed, ids };
}
