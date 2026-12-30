'use strict';
// Import and engine-notice regressions (2.x).
// The shared boot lives in helpers/ui-app.js so the Electron boots are spread across files and
// each file has its own budget; the tests themselves are unchanged.
const test = require('node:test'),
  assert = require('node:assert');
const { boot, closeAll, skip, GAME, sleep } = require('./helpers/ui-app');

/** @type {{ev:Function,waitFor:Function,close:Function}|null} */
let app = null;
test.before(async () => {
  // Skipped where there is no display: a before hook runs even when every test in the file is
  // skipped, and opening the app there is the one thing that cannot work without a display.
  if (skip) return;
  if (!app) app = await boot();
});
test.after(closeAll);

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
    // The copy button is pressed rather than read: what matters is that a press puts the line on
    // the clipboard. Asserting the attribute it carried passed while the button did nothing.
    const copyBtn=document.querySelector('#engnote details button.bt');
    let got=null;
    if(copyBtn){try{navigator.clipboard.writeText=t=>{got=String(t);return Promise.resolve()}}catch(e){}
      copyBtn.click();await w(120)}
    return {before,clicked:true,n,after,details:!!document.querySelector('#engnote details'),why:why(),copy:got==null?'':got}})()`);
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
    for(let i=2;i<=4;i++){
      const g=JSON.parse(base);g.id='fx'+i;g.url='fx'+i;g.date='2026.12.'+String(i).padStart(2,'0');
      await fetch('/api/game',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(g)});
    }
    const r=await (await fetch('/api/store')).json();return (r.games||[]).length})()`);
  assert.ok(held >= 1, 'the library holds games before the screens are read: ' + held);
  await ev('location.reload()');
  await sleep(1500);
  await waitFor("!!document.querySelector('#appnav')", 'the app after the reload');
  await ev(`document.querySelector('[data-nav="lib"]').click()`);
  const rowsSel = "document.querySelectorAll('#lib .lgrid > *, #lib .gr.rows > *').length";
  await waitFor(rowsSel + ' >= 1', 'a library row', 8000);
  assert.ok((await ev(rowsSel)) >= 1, 'the library draws its rows: ' + (await ev(rowsSel)));
  await ev(`document.querySelector('[data-nav="stats"]').click()`);
  const cardsSel = "document.querySelectorAll('#stc .stcard').length";
  await waitFor(cardsSel + ' >= 4', 'the statistics cards', 8000);
  assert.ok((await ev(cardsSel)) >= 4, 'the cards under the headline arrive: ' + (await ev(cardsSel)));
});

// The engine notice is the one screen a reader copies from when something has gone wrong, and its
// copy button is built in a module rather than in markup, so the failure branch of 2.1 only reaches
// it on a machine where the engine cannot start. This drives the module itself: raise the notice,
// press the button, read back what it handed to the clipboard.
test('2.3 the copy button in the engine notice copies the line it sits next to', { skip }, async () => {
  const { ev } = /** @type {any} */ (app);
  const got = await ev(`(async()=>{
    const w=ms=>new Promise(r=>setTimeout(r,ms));
    const m=await import('/js/ui/engine-note.js');
    m.setEngineNote('EACCES: permission denied, open engine', true);
    await w(60);
    const btn=document.querySelector('#engnote details button.bt');
    if(!btn) return {missing:true,note:(document.querySelector('#engnote')||{}).textContent||''};
    let seen=null;
    try{navigator.clipboard.writeText=t=>{seen=String(t);return Promise.resolve()}}catch(e){}
    btn.click();await w(150);
    const out={seen,label:btn.textContent,why:(document.querySelector('#engwhy')||{}).textContent||''};
    if(out.seen==null){try{out.read=await navigator.clipboard.readText()}catch(e){}}
    m.setEngineNote('',false);
    return out})()`);
  assert.ok(!got.missing, 'the notice builds a copy button beside the technical line: ' + JSON.stringify(got));
  const copied = got.seen == null ? got.read : got.seen;
  assert.equal(copied, got.why, 'the button copies the line it sits next to: ' + JSON.stringify(got));
});

test('Ctrl+V is left to the browser, so the paste it carries actually happens', { skip }, async () => {
  // The keydown handler cancelled every shortcut it recognised, and Ctrl+V is on the list. The paste
  // event is the default action of that key, so cancelling the keydown means no paste event ever
  // fires: the documented shortcut did nothing in the PGN box and nothing anywhere else. The app now
  // notes the key and leaves it to the browser, which is where the paste listener gets it from.
  const { ev } = /** @type {any} */ (app);
  const r = await ev(`(()=>{
    const box=document.querySelector('#pgn');
    const make=()=>new KeyboardEvent('keydown',{key:'v',code:'KeyV',ctrlKey:true,bubbles:true,cancelable:true});
    const outside=make();document.body.dispatchEvent(outside);
    const inside=make();if(box)box.dispatchEvent(inside);
    return {outside:outside.defaultPrevented, inside:box?inside.defaultPrevented:false};
  })()`);
  assert.equal(r.outside, false, 'Ctrl+V outside a field must reach the browser');
  assert.equal(r.inside, false, 'Ctrl+V in the PGN box must reach the browser, or nothing is pasted');
});

// The warning about an unprotected key is shown exactly when the app says the key is unprotected, so
// the assertion is against the app's own report rather than against what this machine happens to
// have. A runner with a keyring and a runner without one both pass, and neither can pass by accident
// if the warning stops appearing where it is owed.
test('2.4 the settings screen warns about an unprotected key exactly when the key is unprotected', { skip }, async () => {
  const { ev, waitFor } = /** @type {any} */ (app);
  const st = await ev(`fetch('/api/info').then(async r=>({status:r.status,key:(await r.json().catch(()=>null)||{}).key})).catch(()=>({status:0}))`);
  await ev(`document.querySelector('[data-nav="set"]').click()`);
  await waitFor("!!document.querySelector('#setc')", 'the settings card', 10000);
  const warn = await ev("(()=>{const w=document.querySelector('#keywarn');return w?w.textContent.replace(/\\s+/g,' ').trim():''})()");
  const form = st && st.key && st.key.form;
  if (form === 'raw') {
    assert.ok(warn.length > 0, 'the key is raw, so the warning is shown: ' + JSON.stringify(st));
    assert.match(warn, /Raw Key Storage/, 'and names the storage state: ' + warn);
    assert.match(warn, /AES-256-GCM/, 'with the cipher it is about: ' + warn);
  } else {
    assert.equal(warn, '', 'the key is not raw, so there is nothing to warn about: ' + JSON.stringify(st));
  }
});
