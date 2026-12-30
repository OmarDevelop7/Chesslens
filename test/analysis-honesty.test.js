'use strict';
// Two honesty rules for the analysis, both of which were broken by reading "the engine said
// nothing" as a number.
//
// 1. The UCI side hands back [{cp:0, pv:[]}] when a search produced no line at all. Read as a real
//    0.00 it puts a won position at exactly 50%, and the next real number becomes a loss of thirty
//    points on a move that lost nothing - a blunder for no reason. Nothing may be judged on a
//    position we have no line for, and a refused move must carry no verdict and no accuracy.
// 2. The engine note must never be silent about a fallback to the in-page engine: an empty string
//    with the warning flag used to hide the very sentence the user needed to see.
const test = require('node:test'),
  assert = require('node:assert');
const J = require('../app/js/domain/judge.js');

test('hasLine refuses the protocol placeholder and accepts a real line', () => {
  assert.equal(J.hasLine([{ cp: 0, pv: [] }]), false, 'no line is not an evaluation');
  assert.equal(J.hasLine([{ cp: 0, pv: ['e2e4'] }]), true, 'a 0.00 score with a line is real');
  assert.equal(J.hasLine([]), false);
  assert.equal(J.hasLine(null), false);
  assert.equal(J.hasLine(undefined), false);
});

test('the placeholder, judged as a real score, is the blunder the fix removes', () => {
  // The mover is +400 (81.3%). The position's search came back empty, so wAfter read as 50%.
  const wBefore = J.winPct(400),
    wFake = J.winPct(0);
  const wrong = J.judgeOne({
    uci: 'g1f3',
    best: 'e2e4',
    alts: [{ uci: 'e2e4', w: wBefore }],
    legalCount: 20,
    isRecapture: false,
    sacrifice: false,
    wBefore,
    wAfter: wFake,
    cpBest: 400,
    cpPlayed: 0
  });
  // The label changed when the classification set did: a win given away is a miss now, not a
  // blunder. The point of the case is unchanged - these numbers are a placeholder and must never
  // be printed as a verdict at all, which is what judgeRow refuses (see the next test).
  assert.equal(wrong.k, 'miss', 'the new class relabels this arithmetic; the refusal lives in judgeRow');
  assert.ok(wrong.loss > 31 && wrong.loss < 32, 'by ' + wrong.loss.toFixed(1) + ' win% points');
});

test('judgeRow refuses a position with no line, and a move with no played score', () => {
  const m = { san: 'Nf3', uci: 'g1f3', color: 'w' };
  const base = {
    m,
    best: 'e2e4',
    alts: [{ uci: 'e2e4', w: 81.3 }],
    legalCount: 20,
    isRecapture: false,
    sacrifice: false,
    wBefore: 81.3,
    wAfter: 81.3,
    cpBest: 400,
    cpPlayed: 400
  };
  const noLine = J.judgeRow({ ...base, known: false, ac: 400 });
  assert.equal(noLine.k, 'none', 'no verdict on a position the engine never answered for');
  assert.equal(noLine.loss, 0, 'and no loss claimed for it');
  assert.equal(noLine.acc, null, 'and no accuracy');
  assert.equal(noLine.best, null, 'and no best move invented');
  assert.equal(noLine.m, m, 'the row still knows which move it belongs to');

  const noScore = J.judgeRow({ ...base, known: true, ac: null });
  assert.equal(noScore.k, 'none', 'a played score the analysis never found is refused too');
  assert.equal(noScore.best, 'e2e4', 'but the position does have a best move');

  const judged = J.judgeRow({ ...base, known: true, ac: 400 });
  assert.equal(judged.k, 'excellent', 'a move that lost nothing is still judged');
  assert.equal(judged.acc, 100);
});

test('a refused move neither raises nor lowers the accuracy', () => {
  const winW = [50, 51, 50, 52, 50, 51];
  const row = acc => ({ m: { color: 'w' }, acc });
  const refused = J.judgeRow({
    known: false,
    ac: null,
    m: { san: 'Nf3', uci: 'g1f3', color: 'w' },
    best: null,
    alts: [],
    legalCount: 20,
    isRecapture: false,
    sacrifice: false,
    wBefore: 50,
    wAfter: 50,
    cpBest: 0,
    cpPlayed: null
  });
  const clean = J.gameAccuracy(winW, [row(95), row(95), row(95), row(95), row(95), row(95)]);
  const withRefused = J.gameAccuracy(winW, [row(95), row(95), refused, row(95), row(95), row(95)]);
  const cw = clean.w == null ? NaN : clean.w, rw = withRefused.w == null ? NaN : withRefused.w;
  assert.ok(Math.abs(cw - 95) < 0.01, 'six judged moves at 95 read as 95, got ' + cw);
  assert.ok(Math.abs(rw - 95) < 0.01, 'and a refused move among them changes nothing, got ' + rw);
  // What the old code did with the same row: a null accuracy coerced to 0 in the weighted mean.
  const dragged = (95 * 5 + 0) / 6;
  assert.ok(rw > dragged + 10, 'not the 79 the null would have produced (' + dragged.toFixed(1) + ')');
});

test('a failed desktop engine still shows its warning, and the warning keeps the retry', async () => {
  // A stand-in for the two elements the note touches. It is a test double, not a DOM: the shape is
  // deliberately loose so the test exercises the module's own logic rather than jsdom's.
  /** @type {any} */
  const el = {
    hidden: true,
    textContent: '',
    style: {},
    children: [],
    set innerHTML(v) {
      this.children.length = 0;
    },
    appendChild(n) {
      this.children.push(n);
    }
  };
  globalThis.document = /** @type {any} */ ({
    querySelector: s => (s === '#engnote' ? el : null),
    createElement: () => ({ className: '', dataset: {}, textContent: '', style: {}, innerHTML: '' })
  });
  const M = await import('../app/js/ui/engine-note.js');
  // This is exactly what initPool() passes when the desktop engine fails to start.
  M.setEngineNote('', true);
  assert.equal(el.hidden, false, 'the warning is on screen');
  assert.match(el.textContent, /slower in-page engine/, 'and says what happened');
  assert.equal(el.children.length, 1, 'with its Try again button');
  assert.equal(el.children[0].dataset.act, 'retryeng');
  M.setEngineNote('Stockfish 19 · 2 threads · 128MB', false);
  assert.equal(el.hidden, false);
  assert.equal(el.textContent, 'Stockfish 19 · 2 threads · 128MB', 'a working engine still reports itself');
  M.setEngineNote('', false);
  assert.equal(el.hidden, true, 'a cleared note hides again');
});

// The miss class: a win that was there and was not taken. It is the one verdict that is not a size
// of loss, so it needs its own cases - it may only fire when both scores are real judgements and
// the mover really had a win to convert.
test('a miss needs a real winning best move and a real score for the move played', () => {
  const row = (cpBest, cpPlayed) =>
    J.judgeRow({
      known: true,
      ac: cpPlayed,
      m: { san: 'Nf3', uci: 'g1f3', color: 'w' },
      best: 'e2e4',
      alts: [{ uci: 'e2e4', w: J.winPct(cpBest) }],
      legalCount: 20,
      isRecapture: false,
      sacrifice: false,
      wBefore: J.winPct(cpBest),
      wAfter: J.winPct(cpPlayed),
      cpBest,
      cpPlayed
    });
  assert.equal(row(400, 0).k, 'miss', '+4.00 thrown back to level is a miss');
  assert.equal(row(400, 250).k !== 'miss', true, 'keeping most of the win is not a miss');
  assert.equal(row(80, -50).k !== 'miss', true, 'a small edge lost is not a miss');
  // The placeholder the protocol returns for "no line" never reaches the class: judgeRow refuses it
  // before any verdict is chosen, which is the guard that keeps a fake 0.00 out of the comparison.
  assert.equal(row(400, null).k, 'none', 'no played score, no verdict at all');
});

test('a failed engine with a reason behind it offers the reason, and a note with no home makes one', async () => {
  // The first note of a session can arrive before the row exists: the module then puts the note
  // after the depth control itself, which is the branch that leaves a build saying nothing when it
  // falls back. The reason is a disclosure, so it is only there when there is a reason to show.
  /** @type {any} */
  const parent = { children: /** @type {any[]} */ ([]), insertAdjacentElement(pos, n) { this.children.push([pos, n]); return n; } };
  /** @type {any} */
  const dp = { parentNode: parent, insertAdjacentElement(pos, n) { parent.children.push([pos, n]); return n; } };
  /** @type {any[]} */
  const made = [];
  globalThis.document = /** @type {any} */ ({
    querySelector: s => (s === '#dp' ? dp : s === '#engnote' ? made.find(n => n.id === 'engnote') || null : null),
    createElement: tag => {
      const n = { tag, className: '', dataset: {}, textContent: '', style: {}, children: /** @type {any[]} */ ([]), innerHTML: '', on: /** @type {any} */ ({}), addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); }, append(...k) { this.children.push(...k); }, appendChild(k) { this.children.push(k); } };
      made.push(n);
      return n;
    }
  });
  const M = await import('../app/js/ui/engine-note.js');
  M.setEngineNote('EACCES on the engine binary', true);
  const note = made.find(n => n.id === 'engnote');
  assert.ok(note, 'the note element is created when the row is not there yet');
  assert.equal(parent.children.length, 1, 'and put next to the depth control');
  assert.equal(parent.children[0][0], 'afterend');
  assert.match(note.textContent, /slower in-page engine/);
  const details = note.children.find(c => c.tag === 'details');
  assert.ok(details, 'the reason is offered behind a disclosure');
  const flat = (n, out = []) => {
    out.push(n);
    for (const c of n.children || []) flat(c, out);
    return out;
  };
  const code = flat(details).find(c => c.id === 'engwhy');
  assert.equal(code.textContent, 'EACCES on the engine binary', 'with the reason the server gave');
  assert.equal(code.dir, 'ltr', 'and the path in it is not mirrored by the Arabic layout');
  // The copy control answers its own click. It used to carry a data-copy attribute for a delegated
  // handler in app.js, which was removed as unreachable - this element is built here, so nothing
  // answered it and the button on the failure screen did nothing.
  const copy = flat(details).find(c => c.tag === 'button' && c.className === 'bt');
  assert.ok(copy, 'the reason can be copied');
  assert.equal((copy.on.click || []).length, 1, 'and the button has its own click handler');
});
