'use strict';
// The bugs fixed in 4.3.0 that only show up in the running app, each driven the way a person drives
// them: a real click on the element the page renders, and the reading taken from the page afterwards.
// They are here so the fixes stay fixed - a unit test of a handler would not have caught any of them,
// because every one was about the element the click landed on, or about what the animation painted.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', '.bin', 'electron');
const hasDisplay = () => {
  if (process.env.DISPLAY) return true;
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
};
const skip = !fs.existsSync(ELECTRON)
  ? 'no Electron binary in the tree'
  : !hasDisplay()
    ? 'no display: install xvfb or run with DISPLAY set'
    : false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = u =>
  new Promise((res, rej) =>
    http
      .get(u, r => {
        let d = '';
        r.on('data', c => (d += c));
        r.on('end', () => res(d));
      })
      .on('error', rej)
  );

// One game, seeded through the app's own API so the library screen and the board read it the way
// they read a real library. It ends on a position with a white pawn on e4, the piece the slide is
// measured on.
const GAME = {
  id: 'fx1',
  t: Date.now(),
  w: 'OmarBendary',
  b: 'SicilianFan',
  we: '1874',
  be: '1902',
  res: '1-0',
  date: '2026.12.23',
  open: 'Italian Game',
  pgn: '[Event "Rapid"]\n[Site "Chess.com"]\n[Date "2026.12.23"]\n[White "SicilianFan"]\n[Black "OmarBendary"]\n[Result "1-0"]\n[TimeControl "600+0"]\n\n1. e4 e5 2. Nf3 Nc6 *',
  d: 16,
  me: 'w',
  meta: { tc: '600+0' },
  v: 4,
  ev: [[{ cp: 24, pv: ['e2e4', 'e7e5'] }], [{ cp: 18, pv: ['g1f3'] }], [{ cp: 12, pv: ['b8c6'] }]],
  pm: [null, 'e2e4', 'g1f3'],
  S: {
    aw: 84,
    ab: 76,
    cw: { best: 2, good: 1, inacc: 0, mistake: 0, blunder: 0 },
    cb: { best: 2, good: 0, inacc: 1, mistake: 0, blunder: 0 },
    pw: [2, 1, 0],
    pb: [2, 0, 1]
  }
};

/** @returns {Promise<{ev:Function,waitFor:Function,call:Function,close:Function}>} */
async function boot() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-ui-'));
  const port = 9500 + Math.floor(Math.random() * 300);
  const args = [ELECTRON, '.', '--no-sandbox', '--remote-debugging-port=' + port, '--user-data-dir=' + profile];
  const cmd = process.env.DISPLAY ? ELECTRON : 'xvfb-run';
  const argv = process.env.DISPLAY ? args.slice(1) : ['-a', '--server-args=-screen 0 1400x1000x24', ...args];
  const child = spawn(cmd, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  child.stdout.on('data', c => (log += c));
  child.stderr.on('data', c => (log += c));
  const pid = child.pid;
  const kill = () => {
    try {
      if (pid) process.kill(-pid, 'SIGKILL');
    } catch (e) {
      try {
        child.kill('SIGKILL');
      } catch (x) {
        /* gone */
      }
    }
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch (e) {
      /* the OS reaps it */
    }
  };
  /** @type {any} */
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      const j = JSON.parse(await get('http://127.0.0.1:' + port + '/json/list'));
      target = j.find(t => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) {
      /* not up yet */
    }
  }
  if (!target) {
    kill();
    throw new Error('the app did not open a page\n' + log.slice(-800));
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  let id = 1;
  const call = (method, params) =>
    new Promise(res => {
      const mine = id++;
      const h = e => {
        const m = JSON.parse(e.data);
        if (m.id === mine) {
          ws.removeEventListener('message', h);
          res(m);
        }
      };
      ws.addEventListener('message', h);
      ws.send(JSON.stringify({ id: mine, method, params }));
    });
  await call('Runtime.enable', {});
  const ev = async expr => {
    const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      throw new Error('page: ' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result && r.result.result && r.result.result.value;
  };
  const waitFor = async (expr, what, ms = 60000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await ev(expr)) return true;
      await sleep(200);
    }
    throw new Error('timed out waiting for ' + what);
  };
  await waitFor("location.port!=='' && !!document.querySelector('#appnav')", 'the app');
  // The game goes in through the API the page itself writes to, and the page is reloaded so the
  // library it draws is the library it holds. A seed that silently failed would leave these tests
  // reading empty states, so the count is checked.
  const seeded = await ev(`(async()=>{
    await fetch('/api/game',{method:'PUT',headers:{'content-type':'application/json'},body:${JSON.stringify(JSON.stringify(GAME))}});
    const r=await (await fetch('/api/store')).json();
    return (r.games||[]).length})()`);
  if (seeded !== 1) {
    kill();
    throw new Error('the library holds ' + seeded + ' games after seeding');
  }
  await ev('location.reload()');
  await sleep(1500);
  await waitFor("location.port!=='' && !!document.querySelector('#appnav')", 'the app after the reload');
  return {
    ev,
    waitFor,
    call,
    close: async () => {
      try {
        ws.close();
      } catch (e) {
        /* already gone */
      }
      kill();
    }
  };
}

/** @type {{ev:Function,waitFor:Function,close:Function}|null} */
let app = null;
test.after(async () => {
  if (app) await app.close();
});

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
test('3.0 the played move shows its score on the destination square, inside the board', { skip }, async () => {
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
    const read=()=>{const b=sq('a4')&&sq('a4').querySelector('.evb');const br=bd.getBoundingClientRect();
      if(!b)return null;const q=b.getBoundingClientRect();
      return {text:b.textContent.trim(),inside:q.left>=br.left-0.5&&q.right<=br.right+0.5&&q.top>=br.top-0.5&&q.bottom<=br.bottom+0.5}};
    click('a2');await w(150);click('a4');await w(2600);
    const upright=read();
    const f=document.querySelector('[data-a="f"]');if(f)f.click();await w(800);
    const flipped=read();
    const undo=document.querySelector('[data-x="undo"]');if(undo)undo.click();await w(2200);
    const afterUndo=read();
    return {upright,flipped,afterUndo}})()`);
  assert.ok(!r.err, 'the explorer opened');
  assert.ok(r.upright, 'the move that landed carries a score on its square');
  assert.match(r.upright.text, /[0-9]/, 'and it is a number: ' + r.upright.text);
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
test('2.2 a failed "older games" keeps the list and offers a retry in place', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  const g = (i, opp) => ({
    t: 1700000000000 - i * 86400000,
    w: { n: 'OmarBendary', r: '1874', a: '' },
    b: { n: opp, r: '1800', a: '' },
    res: i % 2 ? '1-0' : '0-1',
    me: 'w',
    date: '2026.12.' + String(20 - i).padStart(2, '0'),
    tc: '600+0',
    open: 'Italian Game',
    url: 'https://www.chess.com/game/live/' + i
  });
  const r = await ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    const real=window.fetch;
    let calls=0;
    const page=(games,more)=>new Response(JSON.stringify({games,more,profile:{name:'OmarBendary',avatar:'',ratings:{}}}),{status:200,headers:{'content-type':'application/json'}});
    window.fetch=(u,o)=>{
      const s=String((u&&u.url)||u);
      if(s.indexOf('/api/import')<0)return real(u,o);
      calls++;
      if(calls===1)return Promise.resolve(page([${JSON.stringify(g(1, 'Alpha'))},${JSON.stringify(g(2, 'Bravo'))}],true));
      if(calls===2)return Promise.resolve(new Response(JSON.stringify({error:'rate_limited',message:'slow down'}),{status:429,headers:{'content-type':'application/json','retry-after':'30'}}));
      return Promise.resolve(page([${JSON.stringify(g(3, 'Charlie'))}],false));
    };
    document.querySelector('[data-nav="home"]').click();
    await w(400);
    const u=document.querySelector('#iuser');
    u.value='OmarBendary';
    document.querySelector('#igo').click();
    await w(1200);
    const loaded=document.querySelectorAll('#gl .ro[data-open-card]').length;
    const older=document.querySelector('#imore');
    const hadOlder=!!older;
    if(older)older.click();
    await w(1200);
    const fail=document.querySelector('#impfail');
    const state={loaded,hadOlder,failRow:!!fail,retry:!!(fail&&fail.querySelector('[data-impretry]')),
      keptAfterFail:document.querySelectorAll('#gl .ro[data-open-card]').length,
      text:fail?fail.textContent.trim().slice(0,120):''};
    const btn=fail&&fail.querySelector('[data-impretry]');
    if(btn)btn.click();
    await w(1200);
    state.afterRetry=document.querySelectorAll('#gl .ro[data-open-card]').length;
    state.failGone=!document.querySelector('#impfail');
    state.calls=calls;
    window.fetch=real;
    return state})()`);
  assert.equal(r.loaded, 2, 'the first page draws its games');
  assert.ok(r.hadOlder, 'the page offers older games');
  assert.ok(r.failRow, 'a failed page leaves a row that stays on screen');
  assert.ok(r.retry, 'and the row carries a retry');
  assert.equal(r.keptAfterFail, 2, 'the games already loaded are still there');
  assert.equal(r.failGone, true, 'the retry clears the failure row when it succeeds');
  assert.equal(r.afterRetry, 3, 'and the games that were waiting arrive: ' + r.calls + ' calls');
});

// 2.1: the desktop engine gets more than one attempt, and the app says so when it gives up. The
// engine cannot start in this environment (no binary in the tree), which is exactly the state the
// retry is for: the test counts the /api/info calls the page makes and reads the notice it shows.
test('2.1 the desktop engine is retried before the slow engine is used, and the notice offers a retry', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  // The premise is a machine where the engine cannot start. CI downloads the bundled Stockfish
  // before it runs the suite (ci.yml, the checks job), so there the engine is up, the note says
  // what it is, and there is nothing to retry: driving the failure would mean deleting the binary
  // the same job just verified. The retry itself is held by test/engine-retry.test.js.
  const infoStatus = await ev("fetch('/api/info').then(r=>r.status).catch(()=>0)");
  if (infoStatus === 200) {
    // Where the engine is up there is no failure to drive, so the test holds the other half of the
    // same note: it says which engine is running, from the engine's own answer.
    await waitFor("!!document.querySelector('#engnote')", 'the engine note', 15000);
    const up = await ev("(()=>{const e=document.querySelector('#engnote');return e&&!e.hidden?e.textContent.trim():''})()");
    assert.match(String(up), /stockfish/i, 'with the engine up the note names it: ' + JSON.stringify(up));
    return;
  }
  await waitFor("!!document.querySelector('#engnote')", 'the engine note');
  // The note shows up while the engine is still being retried and grows its Retry when the last
  // attempt fails. On a two-core runner that is later than the note itself, so wait for the button
  // rather than for the box: the assertions below are about what the reader can press.
  await waitFor("!!document.querySelector('#engnote [data-act=\"retryeng\"]')", 'the retry in the notice', 15000);
  const r = await ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    let n=0;const real=window.fetch;
    window.fetch=(u,o)=>{const s=String((u&&u.url)||u);
      if(s.indexOf('/api/info')>=0){n++;return Promise.resolve(new Response(JSON.stringify({error:'engine_failed',message:'no engine'}),{status:503,headers:{'content-type':'application/json'}}))}
      return real(u,o)};
    const note=()=>{const e=document.querySelector('#engnote');return e?{hidden:e.hidden,text:e.textContent||'',retry:!!e.querySelector('[data-act="retryeng"]')}:null};
    const before=note();
    const why=()=>{const e=document.querySelector('#engwhy');return e?e.textContent.trim():''};
    const b=document.querySelector('#engnote [data-act="retryeng"]');
    if(b)b.click();else return {before,clicked:false};
    await w(6500);
    const after=note();
    window.fetch=real;
    const copyBtn=document.querySelector('#engnote [data-copy]');
    return {before,clicked:true,n,after,details:!!document.querySelector('#engnote details'),why:why(),copy:copyBtn?copyBtn.dataset.copy||'':''}})()`);
  assert.ok(r.clicked, 'the notice offers a retry to press');
  assert.ok(r.n >= 4, 'the desktop engine is tried more than once before the slow one is used: ' + r.n);
  assert.equal(r.after.retry, true, 'and the notice is still there, with its retry, when it gives up again');
  assert.match(r.after.text, /engine/i, 'the notice names the engine: ' + r.after.text);
  // The reason, where it can be read and copied: the sentence above it stays calm, and the
  // line under it is the one that can be acted on. It must not carry the machine's own paths.
  assert.equal(r.details, true, 'the notice offers the technical line behind a disclosure');
  assert.ok(r.why.length > 0, 'and the line says something: ' + JSON.stringify(r.why));
  assert.equal(r.copy.trim(), r.why, 'the copy button carries the same line: copy='+JSON.stringify(r.copy)+' why='+JSON.stringify(r.why));
  assert.ok(!/home\/|Users\\/.test(r.why), 'with no home directory in it: ' + r.why);
});

// 4.0: the motion switch is the operating system's. The app has no setting for it, and when the
// machine asks for less motion every token collapses and the attribute the CSS keys on changes with
// it. The emulated media feature is the only way to drive it without changing the machine.
test('4.0 the OS reduced-motion setting is obeyed, and there is no switch in Settings', { skip }, async () => {
  const { ev, waitFor, call } = /** @type {any} */ (app);
  const read = () => ev(`(()=>{const cs=getComputedStyle(document.documentElement);
    const nav=document.querySelector('#appnav .navitem');
    const sw=document.querySelector('#v-set [data-set^="motion"]');
    return {motion:document.documentElement.dataset.motion,fast:cs.getPropertyValue('--m-fast').trim(),
      navT:nav?getComputedStyle(nav).transitionDuration:null,switchFound:!!sw}})()`);
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await ev('location.reload()');
  await sleep(2500);
  await waitFor("!!document.querySelector('#appnav')", 'the app with reduced motion');
  const reduced = await read();
  assert.equal(reduced.motion, 'reduced', 'the attribute the CSS keys on says reduced');
  assert.equal(reduced.fast, '1ms', 'and the tokens are instant: ' + reduced.fast);
  const ds=String(reduced.navT).split(',').map(x=>x.trim()).filter(Boolean);
  assert.ok(ds.length && ds.every(d=>d==='0.001s'||d==='1ms'), 'every transition really is instant: ' + reduced.navT);
  assert.equal(reduced.switchFound, false, 'and Settings has no switch of its own');
  await call('Emulation.setEmulatedMedia', { features: [] });
  await ev('location.reload()');
  await sleep(2500);
  await waitFor("!!document.querySelector('#appnav')", 'the app with motion back');
  const normal = await read();
  assert.equal(normal.motion, 'full', 'motion comes back when the setting does');
  assert.equal(normal.fast, '120ms', 'with the tokens back: ' + normal.fast);
});

// 6.4: the two screens that draw a run of things draw it in chunks - the first rows are on the page
// inside the click and the rest arrive on their own. The fixture seeds one game, which is less than
// one chunk, so this test fills the library first and then reads both screens to the end.
test('6.4 the library and the statistics screen fill themselves in', { skip }, async () => {
  const s = (app = await boot());
  const { ev, waitFor } = s;
  const held = await ev(`(async()=>{
    const base=${JSON.stringify(JSON.stringify(GAME))};
    for(let i=2;i<=20;i++){
      const g=JSON.parse(base);g.id='fx'+i;g.url='fx'+i;g.date='2026.12.'+String(i).padStart(2,'0');
      await fetch('/api/game',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(g)});
    }
    const r=await (await fetch('/api/store')).json();return (r.games||[]).length})()`);
  assert.ok(held >= 20, 'the library holds twenty games before the screens are read: ' + held);
  await ev('location.reload()');
  await sleep(1500);
  await waitFor("!!document.querySelector('#appnav')", 'the app after the reload');
  await ev(`document.querySelector('[data-nav="lib"]').click()`);
  const rowsSel = "document.querySelectorAll('#lib .lgrid > *, #lib .gr.rows > *').length";
  await waitFor(rowsSel + ' >= 20', 'every library row', 20000);
  assert.ok((await ev(rowsSel)) >= 20, 'all twenty rows arrive: ' + (await ev(rowsSel)));
  await ev(`document.querySelector('[data-nav="stats"]').click()`);
  const cardsSel = "document.querySelectorAll('#stc .stcard').length";
  await waitFor(cardsSel + ' >= 4', 'the statistics cards', 20000);
  assert.ok((await ev(cardsSel)) >= 4, 'the cards under the headline arrive: ' + (await ev(cardsSel)));
});
