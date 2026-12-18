// What the app says about one move.
//
// This used to be a closure inside app.js, where no test could reach it, and it was wrong in a way
// only a rendered screen showed: the sentence that describes the opponent's reply named the move
// but never the opponent, so beside a move labelled blunder it read as praise for the player who
// played it. Nothing here touches the DOM or the app's state: the page passes in the rows and the
// scores it already has and gets back a sentence to insert.
//
// The sentences are HTML. Every move named inside one goes through sanT, which wraps the SAN in a
// direction isolate so it keeps its own direction inside RTL prose, so a caller inserts the string
// as markup. Escaping it prints the wrapper as text in both languages.

import { L } from '../i18n/index.js';
import { sanT } from '../ui/icons.js';
import { losesMaterial } from './pgn.js';

// A mate is stored as 10000 - distance, so anything at or past this is a mate score.
const MATE = 9000;
const PN = { p: ['بيدق', 'pawn'], n: ['حصان', 'knight'], b: ['فيل', 'bishop'], r: ['رخ', 'rook'], q: ['وزير', 'queen'], k: ['ملك', 'king'] };
const pn = x => L(PN[x][0], PN[x][1]);

/**
 * The sentence printed beside one move: what the move did, in the mover's own frame.
 * Every branch names its subject. The opponent's reply is the opponent's, said so in as many
 * words: a bare move name beside a blunder reads as praise for the move that was played.
 * @param {{row:any, i:number, ev:any[], fens:string[]}} o
 * @returns {string[]} the sentences, at most one
 */
export function explainMove(o) {
  const Chess = /** @type {any} */ (globalThis).Chess;
  const r = o.row, i = o.i, ev = o.ev, fens = o.fens, m = r.m, sg = m.color === 'w' ? 1 : -1;
  const before = ev[i] && ev[i][0], after = ev[i + 1] && ev[i + 1][0];
  const bc = (before ? before.cp : 0) * sg, ac = (after ? after.cp : 0) * sg;
  const out = [];
  if (bc >= MATE && ac < MATE) out.push(L('أهدر كش مات إجباري.', 'Missed a forced checkmate.'));
  else if (ac <= -MATE) out.push(L('هذه الحركة سمحت للخصم بكش مات.', 'This move allows checkmate.'));
  const rp = after && after.pv ? after.pv[0] : null;
  if (rp && !out.length) {
    const g = new Chess(fens[i + 1]), x = g.move({ from: rp.slice(0, 2), to: rp.slice(2, 4), promotion: rp[4] });
    // The opponent's reply, and the opponent as the one who wins the piece: the move named here
    // was not played by the player the row belongs to.
    if (x && x.captured && losesMaterial(fens[i], g.fen(), m.color))
      out.push(L(`سيرد الخصم بـ ${sanT(x.san)} ويأخذ ${pn(x.captured)} دون تعويض.`,
        `The opponent replies ${sanT(x.san)} and wins a ${pn(x.captured)} for free.`));
  }
  if (r.best && r.best !== m.uci && !out.length) {
    const g = new Chess(fens[i]), x = g.move({ from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] });
    if (x && x.captured && !m.cap && x.captured !== 'p') out.push(L(`أهدر فرصة أخذ ${pn(x.captured)} بـ ${sanT(x.san)}.`, `Missed ${sanT(x.san)}, winning a ${pn(x.captured)}.`));
    else if (x && /[+#]/.test(x.san) && !/[+#]/.test(m.san)) out.push(L(`كان هناك كش قوي: ${sanT(x.san)}.`, `There was a strong check: ${sanT(x.san)}.`));
  }
  // The sentence is the mover's story, and the eval column beside it is White's: two sign frames
  // side by side, with nothing on screen to say which is which. So the sentence carries no sign at
  // all. It says what the move cost the side that played it, in the same idiom as the eval card.
  // The chips above the sentence print the eval rounded to a tenth, and a player subtracts what he
  // sees. Rounding each chip on its own makes 2.9 and 5.3 sit over a sentence saying 2.5, so the
  // sentence is built from those same printed numbers, never from the raw centipawns.
  if (!out.length) {
    const shown = c => (c < 0 ? -1 : 1) * Number((Math.abs(c) / 100).toFixed(1)), b1 = shown(bc), a1 = shown(ac);
    const side = m.color === 'w' ? L('الأبيض', 'White') : L('الأسود', 'Black');
    if (Math.abs(bc) >= MATE || Math.abs(ac) >= MATE) out.push(L('تغيّر التقييم جوهريًا على هذه الحركة.', 'The evaluation swung sharply on that move.'));
    else {
      const pts = Math.abs(b1 - a1).toFixed(1), up = a1 > b1;
      if (pts === '0.0') out.push(L('لم تغيّر الحركة التقييم.', 'That move did not change the evaluation.'));
      else out.push(up ? L(`كسب ${side} ${pts} نقطة على هذه الحركة.`, `${side} gained ${pts} points on that move.`)
        : L(`خسر ${side} ${pts} نقطة على هذه الحركة.`, `${side} lost ${pts} points on that move.`));
    }
  }
  return out;
}
