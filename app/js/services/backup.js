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
  const acc = g.S, accOk = typeof acc === 'number' ? isFinite(acc) : !!(acc && typeof acc === 'object' && isFinite(acc.aw) && isFinite(acc.ab));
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

/**
 * Write the games back. Batches of 100: one request per game was far too many, and one request for
 * a 50MB file is a spike. A batch that fails falls back to game by game, so one bad entry cannot
 * cost the rest.
 * @param {any[]} good
 * @param {{putMany:Function, put:Function}} store
 * @param {number} [batch]
 * @returns {Promise<{saved:number, failed:number, ids:Set<string>}>}
 */
export async function restoreGames(good, store, batch = 100) {
  let saved = 0, failed = 0;
  const ids = new Set();
  for (let i = 0; i < good.length; i += batch) {
    const part = good.slice(i, i + batch);
    try {
      await store.putMany(part);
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
