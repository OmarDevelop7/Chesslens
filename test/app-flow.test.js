'use strict';
// The app's own analysis pipeline and its exercise flow, end to end.
//
// analyzeText, analyzeAll, verifyMoves, evaluate and saveGame live inside app/app.js, and the
// exercise flow lives on the explorer the game screen owns. Neither is exported, and both are the
// page's real behaviour rather than arithmetic a unit test can reach: the pipeline asks the engine
// position by position, judges what comes back and writes the result to the library. So this drives
// the built app the way a person does - a PGN pasted, Analyze pressed, a move played on the board -
// and reads back what the library actually stored.
//
// It needs a display and the Electron binary. Without either it skips, the way the engine tests
// skip when the binary is not in the tree, so `npm test` still runs everywhere. It runs on one app
// for both tests, because a launch pays for a whole engine analysis.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', '.bin', 'electron');

function hasDisplay() {
  if (process.env.DISPLAY) return true;
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
}
const skip = !fs.existsSync(ELECTRON) ? 'no Electron binary in the tree' : !hasDisplay() ? 'no display: install xvfb or run with DISPLAY set' : false;

// A fixed game with one clear blunder in it (Black walks into Bxf7+ ideas and then gives up the
// e5 pawn), so the deeper second pass has something to re-check and the exercise flow has
// something to train on. Twelve moves of White's, eleven of Black's, twenty-four positions.
const PGN = [
  '[Event "Rated Blitz game"]',
  '[Site "https://lichess.org/abcd1234"]',
  '[White "thibault"]',
  '[Black "anatolii50"]',
  '[Result "1-0"]',
  '[WhiteElo "1802"]',
  '[BlackElo "1771"]',
  '[TimeControl "300+3"]',
  '[Date "2026.12.11"]',
  '',
  '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Bg5 h6 8. Bh4 g5 9. Bg3 Bg4 10. h3 Bxf3 11. Qxf3 Nd4 12. Qd1 *'
].join('\n');
const SANS = PGN.split('\n')
  .filter(l => l && !l.startsWith('['))
  .join(' ')
  .split(/\s+/)
  .filter(t => t && !/^\d+\.+$/.test(t) && !/^(\*|1-0|0-1|1\/2-1\/2)$/.test(t));

const OK_STATUS = 200;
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

/**
 * @typedef {object} Session
 * @property {(expr: string) => Promise<any>} ev
 * @property {(expr: string, what: string, ms?: number) => Promise<boolean>} waitFor
 * @property {() => Promise<void>} close
 * @property {(p: string) => Promise<any>} api
 */
/** @type {Session|null} */
let app = null;

/**
 * Wait, bounded to 15 seconds, for the document the app actually serves. The target is found by
 * URL, but the window can still be showing the document it opened with, and the port and the token
 * are read from that document.
 * @param {(expr: string) => Promise<any>} ev
 * @returns {Promise<boolean>}
 */
async function pageIsUp(ev) {
  // F03: the page carries no token any more, so the check is that the app itself booted - the
  // served document, the nav and the main region the router draws into.
  const ok = async () => (await ev("(location.port !== '' && !!document.querySelector('#appnav') && !!document.querySelector('main'))")) === true;
  for (let i = 0; i < 60; i++) {
    if (await ok()) return true;
    await sleep(250);
  }
  return false;
}

/** @returns {Promise<Session>} */
async function boot() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-flow-'));
  const port = 9400 + Math.floor(Math.random() * 300);
  const electronArgs = [ELECTRON, '.', '--no-sandbox', '--remote-debugging-port=' + port, '--user-data-dir=' + profile];
  const cmd = process.env.DISPLAY ? ELECTRON : 'xvfb-run';
  const argv = process.env.DISPLAY ? electronArgs.slice(1) : ['-a', '--server-args=-screen 0 1400x1000x24', ...electronArgs];
  // Its own process group, so closing the test closes the window xvfb-run started under it too.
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
      /* a locked file: the temp dir is the OS's to reap */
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
  // The page boots asynchronously (the store loads, then the screens draw), so every wait is on
  // the thing the next step needs rather than on a fixed sleep.
  const waitFor = async (expr, what, ms = 90000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await ev(expr)) return true;
      await sleep(200);
    }
    throw new Error('timed out waiting for ' + what);
  };
  // The target is found by URL, but the document behind it can still be the one the window opened
  // with. The port and the token are read from the page, and an empty read there is what made this
  // suite flaky: an empty token answered 401 "unauthorized", an empty port answered ECONNREFUSED on
  // 127.0.0.1:80. So the session starts on the page the app actually serves, or not at all.
  if (!(await pageIsUp(ev))) {
    kill();
    throw new Error('the page never reached the app\n' + log.slice(-800));
  }
  const serverPort = await ev('location.port');
  return {
    ev,
    waitFor,
    close: async () => {
      try {
        ws.close();
      } catch (e) {
        /* already gone */
      }
      kill();
    },
    // The library, read from the server the page writes to: this is what "stored" means.
    // A failed call says what came back, not just that parsing failed: an answer with no body of
    // the shape the test asked for used to surface as "cannot read properties of undefined" two
    // lines later, which names neither the status nor the server's own words.
    //
    // The token is not carried from boot in a variable any more. Under a full suite on a slow box
    // this read came back 401 "unauthorized" in roughly one run in three while the page itself kept
    // working, which means the token the test was holding was not the one the server was checking.
    // Each call asks the page for its token now, and a 401 is retried once with the token the page
    // has at that moment, so the call reads the library the app is writing rather than a stale key.
    api: async p => {
      // F03: the page holds no token and the desktop session adds the header to every request it
      // makes, so the call is made from inside the page rather than with a token this test would
      // have to find somewhere. Same endpoint, same JSON, authenticated the way the app itself is.
      const raw = await ev(`fetch(${JSON.stringify(p)}).then(async r => JSON.stringify({ s: r.status, t: await r.text() }))`);
      const { s, t } = JSON.parse(raw);
      if (s !== OK_STATUS) {
        const e = new Error(p + ' answered ' + s + ': ' + String(t).slice(0, 300));
        /** @type {any} */ (e).status = s;
        throw e;
      }
      try {
        return JSON.parse(t);
      } catch (e) {
        throw new Error(p + ' returned ' + String(t).slice(0, 200));
      }
    }
  };
}

// The board as the reader sees it: the pieces on the squares, read back as a FEN placement field.
// Nothing private is reached for, and it is the same board the exercise is played on.
const BOARD_FEN = `(()=>{
  const out=[];
  for(let r=8;r>=1;r--){
    let row='',empty=0;
    for(const f of 'abcdefgh'){
      const s=document.querySelector('#bd1 .sq[data-sq="'+f+r+'"]');
      const u=s&&s.querySelector('use');
      if(!u){empty++;continue}
      if(empty){row+=empty;empty=0}
      const p=u.getAttribute('href').slice(1);
      row+=p[0]==='w'?p[1]:p[1].toLowerCase();
    }
    if(empty)row+=empty;
    out.push(row);
  }
  return out.join('/');
})()`;

// One click on a square of the explorer's board. The board reads pointer coordinates, so the test
// sends the events a mouse sends, at the middle of the square, which is the only way in.
const clickSquare = sq => `(()=>{
  const el=document.querySelector('#bd1');
  const b=el&&el.querySelector('.sq[data-sq=${JSON.stringify(sq)}]');
  if(!b)return 'no square ${sq}';
  const r=b.getBoundingClientRect();
  const x=r.left+r.width/2,y=r.top+r.height/2;
  const o={bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,pointerType:'mouse',button:0,buttons:1,isPrimary:true};
  el.dispatchEvent(new PointerEvent('pointerdown',o));
  el.dispatchEvent(new PointerEvent('pointerup',{...o,buttons:0}));
  return 'ok';
})()`;

// One app for the file: the second test reads the game the first one analysed.
test.after(async () => {
  if (app) await app.close();
});

test('the analysis pipeline stores what it judged', { skip }, async () => {
  const session = (app = await boot());
  const { ev, waitFor } = session;

  // The depth select is filled from the engine once it is known, so the card existing is not
  // enough: the wait is on the options it needs.
  await waitFor("!!document.querySelector('#pgn') && !!document.querySelector('#dp') && document.querySelector('#dp').options.length > 1", 'the import card');
  // The level is pinned to the fastest one, explicitly, through the app's own control: the depth
  // select plus its change event, which is exactly what the depth dialog dispatches when a level is
  // picked. This file tests the flow, not the engine: at the app's default level a 24-ply game now
  // costs the Strong budget (seconds a position, plus the second pass), and the test would be
  // paying for an engine benchmark inside a 90-second guard. The index is found by value, so the
  // order of the levels is not something this test depends on.
  // What is pinned is the LEVEL, and a level is an index. The depth number under an index is not a
  // constant: depths() is [12,14,16,18] while the in-page engine is the one running and
  // [18,22,26,30] once the desktop engine is up, and the first analysis is exactly when that
  // handover happens - so asserting a depth value here measured which engine answered first, not
  // the app. That is why this assertion failed on an untouched 4.2.0 as well as on the recovery
  // branch, with the values inverted between two machines. The index is what the user set and what
  // has to survive; the depth in force is asserted against the app's own value below.
  const level = await ev(`(()=>{const s=document.querySelector('#dp');
    const fastest=[...s.options].map((o,i)=>[+o.value,i]).sort((a,b)=>a[0]-b[0])[0];
    s.selectedIndex=fastest[1];s.dispatchEvent(new Event('change'));
    const t=document.querySelector('#pgn');t.value=${JSON.stringify(PGN)};t.dispatchEvent(new Event('input',{bubbles:true}));
    return s.selectedIndex})()`);
  assert.equal(await ev("+document.querySelector('#dp').selectedIndex"), level, 'the fastest level is the one pinned');

  await ev("document.querySelector('#go').click()");
  await waitFor("!document.body.classList.contains('analysing') && !document.querySelector('#v-game').hidden", 'the analysed game', 300000);
  await waitFor("!!document.querySelector('#gh').textContent.trim()", 'the game header');

  // What the page shows and what it stored have to be the same analysis.
  const store = await app.api('/api/store');
  assert.equal(store.games.length, 1, 'the game was saved once');
  const g = await app.api('/api/game?id=' + encodeURIComponent(store.games[0].id));

  // The depth the app says it is on, after the analysis: the select is rebuilt from the stored
  // setting, so if the setting had been lost this would disagree with the record.
  assert.equal(await ev("+document.querySelector('#dp').selectedIndex"), level, 'the level setting held');
  // The record and the screen have to agree on the depth in force now, whichever engine is running.
  assert.equal(g.d, await ev("+document.querySelector('#dp').value"), 'stored at the depth the app says it is on');
  assert.equal(g.ev.length, SANS.length + 1, 'one entry per position: every move plus the start');
  for (const [i, lines] of g.ev.entries()) {
    assert.ok(Array.isArray(lines) && lines.length, 'position ' + i + ' has engine lines');
    assert.equal(typeof lines[0].cp, 'number', 'position ' + i + ' carries a score');
    assert.ok(Array.isArray(lines[0].pv) && lines[0].pv.length, 'position ' + i + ' carries a line');
    assert.match(lines[0].pv[0], /^[a-h][1-8][a-h][1-8][qrbn]?$/, 'position ' + i + ' line starts with a move');
  }

  // The played move's own score, which is what makes a loss a loss: the pipeline searches the move
  // that was played as well as the position, so a blunder scores worse than the best move there.
  const played = g.pm.filter(x => x != null);
  assert.ok(played.length >= SANS.length - 2, 'the played move is scored at nearly every position: ' + played.length);
  const worst = g.ev
    .map((l, i) => ({ i, best: l[0].cp, was: g.pm[i] }))
    .filter(x => x.was != null)
    .sort((a, b) => a.was - a.best - (b.was - b.best))[0];
  assert.ok(worst.was - worst.best < -150, 'the worst move gave up real material at position ' + worst.i + ': best ' + worst.best + ', played ' + worst.was);

  // Accuracy and the verdicts, from the rows the screen reads. The second pass searches a few
  // positions for a fixed time, so the figures can move by a little between runs: the bounds are
  // what the test holds, not a printed digit.
  const S = g.S,
    sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  assert.ok(S.aw > 50 && S.aw <= 100, 'White accuracy is a percentage: ' + S.aw);
  assert.ok(S.ab > 20 && S.ab <= 100, 'Black accuracy is a percentage: ' + S.ab);
  // Which side scores lower is not something this game can be trusted to say: accuracy is weighted
  // by how volatile the positions were, so the winner can be the less accurate player. Both sides
  // are scored, and the errors are on the side that made them.
  assert.equal(sum(S.cw), 12, "White's verdicts add up to White's twelve moves: " + JSON.stringify(S.cw));
  assert.equal(sum(S.cb), 11, "Black's verdicts add up to Black's eleven moves: " + JSON.stringify(S.cb));
  // A stored tally only carries the verdicts that happened, so a missing one is a zero.
  const errors = o => (o.blunder || 0) + (o.mistake || 0) + (o.inacc || 0);
  assert.ok(errors(S.cb) >= 1, 'the side that lost material has an error recorded: ' + JSON.stringify(S.cb));

  // The screen agrees with the record: the two accuracies it prints are the two it stored. They
  // count up from zero over 600ms (app/js/ui/countup.js), so this reads once the figure has stopped
  // changing - reading mid-animation measured the animation, not the screen's agreement with the file.
  const readAcc = () => ev("[...document.querySelectorAll('#p-sum .accrow .num')].map(e=>e.textContent.trim()).join(',')");
  let prev = '';
  for (let i = 0; i < 25; i++) {
    const now = await readAcc();
    if (now && now === prev) break;
    prev = now;
    await new Promise(r => setTimeout(r, 120));
  }
  const shown = await ev("[...document.querySelectorAll('#p-sum .accrow .num')].map(e=>e.textContent.trim())");
  assert.equal(shown.length, 2, 'the summary prints both accuracies');
  const want = [S.aw, S.ab].map(v => (Math.round(v * 10) / 10).toFixed(1) + '%');
  assert.deepEqual(shown.slice().sort(), want.slice().sort(), 'the screen shows what was stored');
});

test('the exercise flow asks for the best move, hints, and lets you skip', { skip }, async () => {
  assert.ok(app, 'the app is running from the first test');
  if (!app) throw new Error('the app is not running');
  const session = app;
  const { ev, waitFor } = session;
  const store = await session.api('/api/store');
  const g = await session.api('/api/game?id=' + encodeURIComponent(store.games[0].id));

  await ev('document.querySelector(\'#tabs [data-tab="mis"]\').click()');
  await waitFor(
    '!!document.querySelector(\'#p-mis [data-act="train"]\') && !document.querySelector(\'#p-mis [data-act="train"]\').disabled',
    'the training button'
  );
  const listed = await ev("document.querySelectorAll('#p-mis .ro.k').length");
  assert.ok(listed >= 1, 'the mistakes tab lists at least one exercise: ' + listed);
  await ev('document.querySelector(\'#p-mis [data-act="train"]\').click()');
  await waitFor("!!document.querySelector('.exn')", 'the first exercise');
  const card = await ev("document.querySelector('.exn').textContent.replace(/\\s+/g,' ').trim()");
  const total = Number((card.match(/\/\s*(\d+)/) || [])[1]);
  assert.equal(total, listed, 'the exercises are the mistakes the tab lists: ' + card);
  assert.match(card, /(^|\D)1\s*\//, 'the card starts at the first exercise: ' + card);

  // Which position this exercise is: the board it is played on, matched against the game's own
  // positions. That gives the played move (from the PGN) and the best move (the stored line).
  const placement = await ev(BOARD_FEN);
  const places = await ev(
    `(()=>{const c=new Chess();const out=[c.fen().split(' ')[0]];for(const s of ${JSON.stringify(SANS)}){try{c.move(s)}catch(e){return null}out.push(c.fen().split(' ')[0])}return out})()`
  );
  assert.ok(places, 'the PGN replays');
  const i = places.indexOf(placement);
  assert.ok(i >= 0, 'the exercise position is one of the game positions: ' + placement);
  const best = g.ev[i][0].pv[0];
  const playedUci = await ev(
    `(()=>{const c=new Chess();const sans=${JSON.stringify(SANS)};for(let k=0;k<${i};k++)c.move(sans[k]);const m=c.move(sans[${i}]);return m?m.from+m.to+(m.promotion||''):''})()`
  );
  assert.ok(best && playedUci, 'both moves are known: best ' + best + ', played ' + playedUci);

  // The hint names the engine's move for this position and does not move a piece.
  const before = await ev("document.querySelector('#bd1').innerHTML.length");
  await ev('document.querySelector(\'[data-x="hint"]\').click()');
  await waitFor("!!document.querySelector('.lb .san')", 'the hint');
  assert.equal(await ev("document.querySelector('#bd1').innerHTML.length"), before, 'the hint does not move a piece');

  // retryCheck's win% comparison, the wrong way round: the move the game played is the reason this
  // exercise exists, so it is not good enough and the card offers to try again.
  const from = playedUci.slice(0, 2),
    to = playedUci.slice(2, 4);
  assert.equal(await ev(clickSquare(from)), 'ok');
  await ev(clickSquare(to));
  await waitFor('!!document.querySelector(\'[data-x="again"]\')', 'the verdict on the played move', 30000);
  assert.equal(await ev('!!document.querySelector(\'[data-x="next"]\')'), false, 'a losing move is not accepted');

  // Try again puts the position back, then the engine's own move is accepted: the best move is
  // within nothing of itself, so the comparison says yes without a search.
  await ev('document.querySelector(\'[data-x="again"]\').click()');
  await waitFor('!document.querySelector(\'[data-x="again"]\')', 'the position to reset');
  assert.equal(await ev(BOARD_FEN), placement, 'try again restores the position');
  assert.equal(await ev(clickSquare(best.slice(0, 2))), 'ok');
  await ev(clickSquare(best.slice(2, 4)));
  await waitFor('!!document.querySelector(\'[data-x="next"]\')', 'the verdict on the best move', 30000);

  // Next moves on, and skipping through the rest ends the run and leaves the explorer.
  await ev('document.querySelector(\'[data-x="next"]\').click()');
  let guard = 0;
  while ((await ev("!!document.querySelector('.exn')")) && guard++ < 40) {
    const skipBtn = await ev('!!document.querySelector(\'[data-x="skip"]\')');
    if (!skipBtn) break;
    await ev('document.querySelector(\'[data-x="skip"]\').click()');
    await sleep(200);
  }
  assert.equal(await ev("!!document.querySelector('.exn')"), false, 'skipping every exercise ends the run');
  assert.equal(await ev("document.body.classList.contains('x-on')"), false, 'and leaves the explorer');
});
