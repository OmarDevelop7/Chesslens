'use strict';
/* The figures on the statistics screen, in a file node can test.
 *
 * Every number here is one a user reads and believes: average accuracy, wins and losses, big
 * mistakes per game, mistakes by phase, score per opening. They are computed from games that may
 * have been saved by three different versions of the app, so the accuracy reader accepts both
 * shapes a game can carry it in.
 */
// Older backups carry one accuracy number; newer ones carry the pair per side.
function accuracyOf(g) {
  const a = g && g.S;
  if (typeof a === 'number' && isFinite(a)) return [a, isFinite(g.Sb) ? g.Sb : 100 - a];
  if (a && isFinite(a.aw) && isFinite(a.ab)) return [a.aw, a.ab];
  return null;
}

// games: the library entries for this user. names: the usernames that are "me", any case.
// ownSide: no username is set, so each game says which side was yours (the library records it when
// the game is saved). Without it a screen with no username counted nothing and printed zeros as
// if they were the user's results.
// Which saved games are yours: the side the library recorded when no username is set, or your
// username on either side when one is. Exported because the screen draws a trend from the same
// population the figures come from - counted from the raw library it showed seven games under a
// card that said there were none.
function myGames(games, names, ownSide) {
  const set = new Set((names || []).filter(Boolean).map(n => String(n).toLowerCase()));
  const byMe = !set.size && !!ownSide;
  return (games || []).filter(g => byMe
    ? (g.me === 'w' || g.me === 'b')
    : set.has(String(g.w).toLowerCase()) || set.has(String(g.b).toLowerCase()));
}

function statsFrom(games, names, noOpening, ownSide) {
  const set = new Set((names || []).filter(Boolean).map(n => String(n).toLowerCase()));
  const byMe = !set.size && !!ownSide;
  const sideOf = e => (e.me === 'w' || e.me === 'b') ? e.me : null;
  games = myGames(games, names, ownSide);         // a game you are not in is not your statistic
  let W = 0, Dr = 0, Lo = 0, U = 0, acc = 0, accN = 0, bm = 0;
  const ph = [0, 0, 0], op = {}, tr = [];
  for (const e of games.slice().reverse()) {
    const mine = byMe ? sideOf(e) === 'w' : set.has(String(e.w).toLowerCase());
    const PA = accuracyOf(e) || [0, 0], a = mine ? PA[0] : PA[1], S = e.S || {};
    const counts = (mine ? S.cw : S.cb) || {};
    const phase = Array.isArray(mine ? S.pw : S.pb) ? (mine ? S.pw : S.pb) : [0, 0, 0];
    // A game with no result (an unfinished import) is neither a win nor a loss.
    const decided = e.res === '1-0' || e.res === '0-1';
    const draw = e.res === '1/2-1/2';
    const score = draw ? 0.5 : decided ? ((e.res === '1-0') === mine ? 1 : 0) : null;
    if (draw) Dr++; else if (score === 1) W++; else if (score === 0) Lo++; else U++;
    // A game with no accuracy stored (imported, not analysed yet) is not a zero in the average:
    // six games with one analysed one read "0% average" above "Last game 74%".
    if (accuracyOf(e)) { acc += a; accN++; }
    bm += (counts.mistake || 0) + (counts.blunder || 0);
    for (let i = 0; i < 3; i++) ph[i] += +phase[i] || 0;
    tr.push(a);
    const key = (e.open || noOpening || '').replace(/:.*/, '');
    // The opening card shows how many games and the win rate, so that is what is kept. An accuracy
    // sum was accumulated here too and never read, and it divided games with no accuracy as if they
    // were zero - the same zero this file refuses in the average above.
    const o = op[key] = op[key] || { n: 0, s: 0 };
    o.n++; o.s += score || 0;
  }
  const n = games.length || 1;
  return {
    n: games.length, accN, W, Dr, Lo, U,
    avgAcc: accN ? acc / accN : 0,
    bigPerGame: bm / n,
    phase: ph, phaseTotal: ph.reduce((a, b) => a + b, 0) || 1,
    openings: op, trend: tr
  };
}

export { accuracyOf, statsFrom, myGames };
