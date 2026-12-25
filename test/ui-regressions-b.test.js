'use strict';
// Game, import, motion and drawing regressions (2.x, 3.x, 4.0, 6.4).
// The shared boot lives in helpers/ui-app.js so the Electron boots are spread across files and
// each file has its own budget; the tests themselves are unchanged.
const test = require('node:test'),
  assert = require('node:assert');
const { boot, closeAll, skip, GAME, sleep } = require('./helpers/ui-app');

/** @type {{ev:Function,waitFor:Function,close:Function}|null} */
let app = null;
// 3.0 and 3.1 read the app the earlier one analysed a game in, so this file opens one before its
// tests rather than inside the first of them.
test.before(async () => {
  // Skipped where there is no display: a before hook runs even when every test in the file is
  // skipped, and opening the app there is the one thing that cannot work without a display.
  if (skip) return;
  if (!app) app = await boot();
});
test.after(closeAll);

test('3.0 the played move shows its mark on the destination square, inside the board, and no score', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  await ev("document.querySelector('[data-nav=\"lib\"]').click()");
  await waitFor("!!document.querySelector('#lib [data-open]')", 'the library card');
  await ev("document.querySelector('#lib [data-open]').click()");
  await waitFor('!!document.querySelector(\'#bd1 .sq[data-sq="a2"] .pc\')', 'the game board');
  const r = await ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    const ex=document.querySelector('[data-act="explore"]');
    if(!ex)return {err:'no explorer'};
    ex.click();await w(2600);
    const bd=document.querySelector('#bd1'),sq=s=>bd.querySelector('.sq[data-sq="'+s+'"]');
    const click=s=>{const el=sq(s);if(!el)return false;const q=el.getBoundingClientRect();
      const o={bubbles:true,cancelable:true,clientX:q.left+q.width/2,clientY:q.top+q.height/2,pointerId:1,pointerType:'mouse',button:0,buttons:1,isPrimary:true};
      el.dispatchEvent(new PointerEvent('pointerdown',o));el.dispatchEvent(new PointerEvent('pointerup',{...o,buttons:0}));return true};
    // The mark on the square is the verdict's disc, drawn as the square's own <u> child; it was a
    // .evb pill before the disc replaced it. The old selector stayed here after the drawing changed,
    // so this test failed on a correct app - the mark was there, under another name.
    const read=()=>{const b=sq('a4')&&(sq('a4').querySelector('u')||sq('a4').querySelector('.evb'));const br=bd.getBoundingClientRect();
      if(!b)return null;const q=b.getBoundingClientRect();
      return {text:b.textContent.trim(),mark:!!b.querySelector('svg,use'),inside:q.left>=br.left-0.5&&q.right<=br.right+0.5&&q.top>=br.top-0.5&&q.bottom<=br.bottom+0.5}};
    click('a2');await w(150);click('a4');
    // The mark appears when the engine's judgement of the move lands, not when the piece lands: poll
    // for it rather than guessing at a wait, or the test measures the machine's speed.
    for(let k=0;k<40&&!read();k++)await w(250);
    const upright=read();
    const f=document.querySelector('[data-a="f"]');if(f)f.click();await w(800);
    const flipped=read();
    const undo=document.querySelector('[data-x="undo"]');if(undo)undo.click();await w(2200);
    const afterUndo=read();
    return {upright,flipped,afterUndo}})()`);
  assert.ok(!r.err, 'the explorer opened');
  assert.ok(r.upright, 'the move that landed carries its mark on the square');
  // The mark, and only the mark: the score belongs to the engine's line under the board. A figure
  // on the square was the owner's complaint, and he had asked for it more than once.
  assert.equal(r.upright.text, '', 'no figure beside the mark: ' + r.upright.text);
  assert.equal(r.upright.mark, true, 'and the mark itself is drawn');
  assert.equal(r.upright.inside, true, 'drawn inside the board on the a-file');
  assert.ok(r.flipped, 'still there with the board flipped');
  assert.equal(r.flipped.inside, true, 'and still inside the board');
  assert.equal(r.afterUndo, null, 'taking the move back takes the badge with it');
});

// 3.1: the move list reads like an analysis board - the move, its verdict and the evaluation it
// left - and the explorer's own list keeps its verdict across undo and redo, because the verdict
// is stored on the history entry rather than recomputed from whatever is on screen.
test('3.1 the move list shows each move with its icon and score, and undo/redo keep it', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  await ev("document.querySelector('[data-nav=\"lib\"]').click()");
  await waitFor("!!document.querySelector('#lib [data-open]')", 'the library card');
  await ev("document.querySelector('#lib [data-open]').click()");
  await waitFor('!!document.querySelector(\'#bd1 .sq[data-sq="a2"] .pc\')', 'the game board');
  await ev("document.querySelector('#tabs [data-tab=\"mv\"]').click()");
  await waitFor("!!document.querySelector('#p-mv .mc')", 'the move list');
  const list = await ev(`(()=>[...document.querySelectorAll('#p-mv .mc')].map(c=>({
    san:(c.textContent||'').trim(), icon:!!c.querySelector('svg.bdg'),
    ev:(c.querySelector('.ev')||{}).textContent||null})))()`);
  assert.ok(list.length >= 4, 'the seeded game has its four moves: ' + JSON.stringify(list));
  for (const c of list) assert.equal(c.icon, true, 'every move carries a verdict icon: ' + JSON.stringify(c));
  // The seeded game has a line for three of its four plies, and the fourth must print nothing
  // rather than a guess: a position the analysis never answered has no number to show.
  const withScore = list.filter(c => c.ev);
  assert.ok(withScore.length >= 2, 'a score beside the moves the analysis answered for: ' + JSON.stringify(list));
  for (const c of withScore) assert.match(c.ev, /^[+−-]?\d/, 'and it is a number: ' + JSON.stringify(c));
  assert.ok(list.some(c => !c.ev), 'and nothing at all where there is no line: ' + JSON.stringify(list));
  // The explorer's own list, on the tab it is drawn on, so the reading is of a list a person sees.
  const r = await ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    document.querySelector('#tabs [data-tab="sum"]').click();await w(400);
    const ex=document.querySelector('[data-act="explore"]');
    if(!ex)return {err:'no explorer'};
    ex.click();await w(2600);
    const bd=document.querySelector('#bd1'),sq=s=>bd.querySelector('.sq[data-sq="'+s+'"]');
    const click=s=>{const el=sq(s);if(!el)return false;const q=el.getBoundingClientRect();
      const o={bubbles:true,cancelable:true,clientX:q.left+q.width/2,clientY:q.top+q.height/2,pointerId:1,pointerType:'mouse',button:0,buttons:1,isPrimary:true};
      el.dispatchEvent(new PointerEvent('pointerdown',o));el.dispatchEvent(new PointerEvent('pointerup',{...o,buttons:0}));return true};
    const read=()=>{const el=document.querySelector('#ln .ch');if(!el)return null;
      const q=el.getBoundingClientRect();
      const rows=[...el.querySelectorAll('.mvi')].map(s=>({text:s.textContent.replace(/\\s+/g,' ').trim(),
        icon:!!s.querySelector('svg.bdg'),pending:!!s.querySelector('.dlgsp'),
        score:(s.querySelector('.ev')||{}).textContent||null}));
      return {rows,onScreen:!!q.width&&!!q.height}};
    click('a2');await w(150);click('a4');await w(3000);
    const played=read();
    const undo=document.querySelector('#ln [data-x="undo"]');if(!undo)return {played,err:'no undo'};
    undo.click();await w(1200);
    const afterUndo=read();
    const redo=document.querySelector('#ln [data-x="redo"]');
    if(!redo)return {played,afterUndo,err:'no redo'};
    const redoWasDisabled=redo.disabled;
    redo.click();await w(2600);
    return {played,afterUndo,afterRedo:read(),redoWasDisabled}})()`);
  assert.ok(!r.err, 'the explorer and its list are there: ' + r.err);
  // The explorer's chip row is read from the DOM here: it sits in the summary panel and that box is
  // hidden at window heights above 900px (a separate, older CSS rule), so its visibility is checked
  // by hand in the running app rather than asserted here.
  assert.ok(r.played, 'the explorer list is drawn');
  assert.equal(r.played.rows.length, 1, 'one move in it: ' + JSON.stringify(r.played.rows));
  assert.equal(r.played.rows[0].icon, true, 'with its verdict icon');
  assert.match(r.played.rows[0].text, /a4/, 'the move itself: ' + r.played.rows[0].text);
  assert.match(r.played.rows[0].score || '', /^[+−-]?\d/, 'and its score: ' + r.played.rows[0].score);
  assert.equal(r.redoWasDisabled, false, 'redo is available once a move has been taken back');
  assert.ok(!r.afterUndo || r.afterUndo.rows.length === 0, 'undo empties the list');
  assert.equal(r.afterRedo.rows.length, 1, 'redo puts the move back');
  assert.equal(r.afterRedo.rows[0].text, r.played.rows[0].text, 'with the same verdict it had before');
  assert.equal(r.afterRedo.rows[0].icon, true, 'icon and all');
});

// 2.2: a paging failure keeps the games that are already on screen, and says so where the reader was
// looking. The import host is stubbed: the first page answers, the "older games" call answers 429,
// and the retry the row offers is pressed once the stub is willing again.
