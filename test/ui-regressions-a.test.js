'use strict';
// Editor and board regressions (1.x).
// The shared boot lives in helpers/ui-app.js so the Electron boots are spread across files and
// each file has its own budget; the tests themselves are unchanged.
const test = require('node:test'),
  assert = require('node:assert');
const { boot, closeAll, skip, GAME, sleep } = require('./helpers/ui-app');

/** @type {{ev:Function,waitFor:Function,close:Function}|null} */
let app = null;
test.after(closeAll);

test('1.1 the source switch answers a click on either tab', { skip }, async () => {
  const s = (app = await boot());
  const { ev, waitFor } = s;
  await waitFor('!!document.querySelector(\'#isite [data-s="l"]\')', 'the source switch');
  // The switch is reachable as a button: a <b role=tab> fell through the page's delegated click
  // handler, so this is also the assertion that the markup is the kind the handler accepts.
  const tags = await ev("[...document.querySelectorAll('#isite [data-s]')].map(e=>e.tagName)");
  assert.deepEqual(tags, ['BUTTON', 'BUTTON'], 'both tabs are buttons');
  const read = () =>
    ev("[...document.querySelectorAll('#isite [data-s]')].map(e=>e.dataset.s+':'+(e.classList.contains('on')?'on':'off')+':'+e.getAttribute('aria-selected'))");
  assert.deepEqual(await read(), ['c:on:true', 'l:off:false'], 'Chess.com is the source to begin with');
  await ev('document.querySelector(\'#isite [data-s="l"]\').click()');
  assert.deepEqual(await read(), ['c:off:false', 'l:on:true'], 'clicking Lichess makes it the source');
  await ev('document.querySelector(\'#isite [data-s="c"]\').click()');
  assert.deepEqual(await read(), ['c:on:true', 'l:off:false'], 'and back again');
});

test('1.2 the depth dialog only lands on Done', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  await ev("document.querySelector('#pgntog').click()");
  await waitFor("document.querySelector('#dp') && document.querySelector('#dp').options.length>1", 'the depth control');
  const pickAnd = how =>
    ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    const s=document.querySelector('#dp'),i0=s.selectedIndex;
    document.querySelector('#ddb').click();await w(350);
    const n=document.querySelectorAll('#dlgpanel [data-di]').length;
    const pick=(i0+1)%n;
    document.querySelector('#dlgpanel [data-di="'+pick+'"]').click();await w(150);
    const during=s.selectedIndex;
    ${how};
    await w(400);
    return {i0,pick,during,after:s.selectedIndex}})()`);

  const cancel = await pickAnd("document.querySelector('#dlgpanel [data-dlgclose]').click()");
  assert.equal(cancel.during, cancel.i0, 'the level does not move while the dialog is open');
  assert.equal(cancel.after, cancel.i0, 'Cancel leaves the level where it was');

  const esc = await pickAnd("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert.equal(esc.after, esc.i0, 'Escape leaves the level where it was');

  const done = await pickAnd("document.querySelector('#dlgpanel [data-done]').click()");
  assert.equal(done.after, done.pick, 'Done applies the level that was picked');
});

test('1.3 the library grid is not drawn as one card', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  await ev('document.querySelector(\'[data-nav="lib"]\').click()');
  await waitFor("!!document.querySelector('#lib .lgrid')", 'the card grid');
  const box = await ev(`(()=>{const g=document.querySelector('#lib .lgrid'),c=getComputedStyle(g),b=getComputedStyle(g,'::before');
    return {bg:c.backgroundColor,shadow:c.boxShadow,before:b.content,radius:c.borderRadius,cards:g.children.length}})()`);
  assert.ok(box.cards > 0, 'the grid holds the cards');
  assert.equal(box.bg, 'rgba(0, 0, 0, 0)', 'the grid paints no background of its own');
  assert.equal(box.shadow, 'none', 'and no shadow');
  assert.equal(box.before, 'none', 'and no hairline ring around the whole shelf');
});

test('1.4 the sliding piece never grows past its square', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  await ev("document.querySelector('#lib [data-open]').click()");
  await waitFor('!!document.querySelector(\'#bd1 .sq[data-sq="e2"] .pc\')', 'the game board');
  const m = await ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    const bd=document.querySelector('#bd1'),sq=s=>bd.querySelector('.sq[data-sq="'+s+'"]');
    document.querySelector('[data-a="s"]').click();await w(500);
    let grow=0,blur=0,on=true;
    const tick=()=>{if(!on)return;const pc=sq('e4')&&sq('e4').querySelector('.pc');
      if(pc){const p=pc.getBoundingClientRect(),q=sq('e4').getBoundingClientRect(),c=getComputedStyle(pc);
        grow=Math.max(grow,p.width/q.width);
        const b=c.filter.match(/blur\\(([\\d.]+)px\\)/);if(b)blur=Math.max(blur,+b[1]);}
      requestAnimationFrame(tick)};
    requestAnimationFrame(tick);
    document.querySelector('[data-a="n"]').click();await w(450);on=false;
    return {grow:+grow.toFixed(3),blur}})()`);
  assert.ok(m.grow <= 1.0, 'the moving piece is never wider than its square: ' + m.grow);
  assert.equal(m.blur, 0, 'and is not blurred');
});

// The drag is the other way a piece moves, and it had the same overhang: the ghost was 1.18 of a
// square and sat 6% above the cursor. This drags a pawn to a square it cannot reach, then to one it
// can, and reads the ghost's size, the board afterwards and the ghost's own removal.
const DRAG = `(async()=>{
  const w=ms=>new Promise(r=>setTimeout(r,ms));
  const bd=document.querySelector('#bd1');
  const sq=s=>bd.querySelector('.sq[data-sq="'+s+'"]');
  const at=s=>{const r=sq(s).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}};
  const pe=(t,x,y)=>new PointerEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,pointerType:'mouse',button:0,buttons:1,isPrimary:true});
  const drag=async(from,to)=>{const a=at(from),b=at(to);
    sq(from).dispatchEvent(pe('pointerdown',a.x,a.y));
    bd.dispatchEvent(pe('pointermove',a.x,a.y-30));
    bd.dispatchEvent(pe('pointermove',b.x,b.y));
    const g=document.querySelector('.ghost');
    const size=g?{gw:+g.getBoundingClientRect().width.toFixed(1),sw:+sq(from).getBoundingClientRect().width.toFixed(1),cx:+g.getBoundingClientRect().left.toFixed(0),px:+b.x.toFixed(0)}:null;
    bd.dispatchEvent(pe('pointerup',b.x,b.y));
    await w(400);
    return {size,ghosts:document.querySelectorAll('.ghost').length}};
  document.querySelector('[data-a="s"]').click();await w(500);
  const bad=await drag('e2','e5');
  const afterBad={e2:!!sq('e2')&&!!sq('e2').querySelector('.pc'),e5:!!sq('e5')&&!!sq('e5').querySelector('.pc')};
  const good=await drag('e2','e4');
  const afterGood={e2:!!sq('e2')&&!!sq('e2').querySelector('.pc'),e4:!!sq('e4')&&!!sq('e4').querySelector('.pc')};
  return {bad,afterBad,good,afterGood}})()`;

test('1.4b a dragged piece is a square wide, and an illegal drop puts it back', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  await ev("document.querySelector('[data-nav=\"lib\"]').click()");
  await waitFor("!!document.querySelector('#lib [data-open]')", 'the library card');
  await ev("document.querySelector('#lib [data-open]').click()");
  await waitFor('!!document.querySelector(\'#bd1 .sq[data-sq="e2"] .pc\')', 'the game board');
  const r = await ev(DRAG);
  assert.ok(r.bad.size, 'the drag produced a piece under the cursor');
  assert.ok(r.bad.size.gw <= r.bad.size.sw * 1.02, 'the dragged piece is the size of a square: ' + r.bad.size.gw + ' in ' + r.bad.size.sw);
  assert.equal(r.bad.ghosts, 0, 'the illegal drop leaves no piece behind under the cursor');
  assert.deepEqual(r.afterBad, { e2: true, e5: false }, 'and the pawn is still on e2');
  assert.equal(r.good.ghosts, 0, 'the legal drop leaves no ghost either');
  assert.deepEqual(r.afterGood, { e2: false, e4: true }, 'and the pawn is on e4');
});

// Flipped, and in the smallest window the app opens at: the same measurement, because the slide's
// overhang used to depend on nothing but the square's size and the piece's scale.
test('1.4c the slide stays inside its square when flipped and in a small window', { skip }, async () => {
  const { ev, waitFor, call } = /** @type {any} */ (app);
  await ev("document.querySelector('[data-nav=\"lib\"]').click()");
  await waitFor("!!document.querySelector('#lib [data-open]')", 'the library card');
  await ev("document.querySelector('#lib [data-open]').click()");
  await waitFor('!!document.querySelector(\'#bd1 .sq[data-sq="e2"] .pc\')', 'the game board');
  const measure = `(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    const bd=document.querySelector('#bd1'),sq=s=>bd.querySelector('.sq[data-sq="'+s+'"]');
    document.querySelector('[data-a="s"]').click();await w(450);
    let grow=0,on=true;
    const tick=()=>{if(!on)return;const pc=sq('e4')&&sq('e4').querySelector('.pc');
      if(pc){const p=pc.getBoundingClientRect(),q=sq('e4').getBoundingClientRect();grow=Math.max(grow,p.width/q.width)}
      requestAnimationFrame(tick)};
    requestAnimationFrame(tick);
    document.querySelector('[data-a="n"]').click();await w(420);on=false;
    return +grow.toFixed(3)})()`;
  const plain = await ev(measure);
  assert.ok(plain <= 1.0, 'upright: ' + plain);
  await ev("document.querySelector('[data-a=\"f\"]').click()");
  const flipped = await ev(measure);
  assert.ok(flipped <= 1.0, 'flipped: ' + flipped);
  await call('Emulation.setDeviceMetricsOverride', { width: 420, height: 560, deviceScaleFactor: 1, mobile: false });
  await new Promise(r => setTimeout(r, 500));
  const small = await ev(measure);
  assert.ok(small <= 1.0, '420x560: ' + small);
  await call('Emulation.clearDeviceMetricsOverride', {});
});

// 3: the score of the move that landed, on the square it landed on. The badge is the square's own
// child, so it cannot be painted outside the board - which is what this measures on an edge file,
// with the board flipped, and after the move is taken back.
