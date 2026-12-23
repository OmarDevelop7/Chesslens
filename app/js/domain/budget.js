// How long each position may be searched, in one place, because two passes ask the question and the
// answer has to agree: the second pass judges the moves whose labels and accuracy the reader sees,
// so it can never be given less time than the pass it is checking.
//
// The table is milliseconds per position at each level. The game-wide cap keeps a 300-position game
// from running for an hour; the floor keeps a long game from being "analysed" at 120ms a move.
export const BUDGET = { 18: 600, 22: 3000, 26: 8000, 30: 15000 };
export const CEILING = 30;

/** The per-position time for the first pass. */
export function mainBudget(depth, positions, cap) {
  return Math.max(400, Math.min(BUDGET[depth] || 1500, Math.round(cap / Math.max(1, positions))));
}

/** The depth the re-check asks for: deeper than the pass it is checking, never above the ceiling. */
export function recheckDepth(depth, native) {
  return native ? Math.min(CEILING, Math.max(20, depth + 4)) : Math.min(20, depth + 2);
}

/**
 * The per-position time for the re-check. It is never less than the first pass got for the same
 * position: asking for a deeper search in less time is how a "double-check" used to come back
 * shallower than the number printed beside the accuracy, so the verdict and the depth disagreed.
 * The re-check only searches the flagged positions, so it gets the whole cap to itself.
 */
export function recheckBudget(depth, recheck, o) {
  const flagged = o.flagged, cap = o.cap;
  const first = mainBudget(depth, flagged, cap);
  const want = BUDGET[recheck] || BUDGET[depth] || 1500;
  const per = Math.max(400, Math.min(want, Math.round(cap / Math.max(1, flagged))));
  // The in-page engine has no clock to spend, so its re-check is the same depth ladder as its pass.
  const floor = o.native ? Math.max(800, Math.min(4000, 600 * Math.max(1, o.cores || 1))) : first;
  return Math.max(first, per, floor);
}
