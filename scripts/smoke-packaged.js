'use strict';
// Open the packaged app and check it is really the app: the window loads, the page script ran, the
// server answered with a token, and the bundled engine is there. This is the check that would
// have caught a module missing from package.json's files list, which no unit test can see.
//   node scripts/smoke-packaged.js [path-to-binary]
const { spawn } = require('child_process');
const http = require('http'),
  path = require('path'),
  fs = require('fs'),
  os = require('os'),
  net = require('net');

// The artifact people install is the Windows exe, so this runs on both: the unpacked folder has the
// same shape on each, and only the name inside it differs.
const WIN = process.platform === 'win32';
const OK_STATUS = 200;
const BIN = process.argv[2] || path.join(__dirname, '..', 'dist', WIN ? 'win-unpacked' : 'linux-unpacked', WIN ? 'ChessLens.exe' : 'chesslens');
// A fixed port here is a trap: a run killed by a timeout leaves its Electron behind, the next run
// binds nothing, connects to the zombie's page and reads a stale app. Ask the OS for a free port.
const freePort = () =>
  new Promise((res, rej) => {
    const s = net.createServer();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const n = s.address().port;
      s.close(() => res(n));
    });
  });
let PORT = 0;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-smoke-'));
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

const fail = msg => {
  console.error('SMOKE FAILED: ' + msg);
  try {
    proc.kill('SIGKILL');
  } catch (e) {}
  process.exit(1);
};
let proc;

(async () => {
  PORT = await freePort();
  if (!fs.existsSync(BIN)) fail('no binary at ' + BIN + ' (build it first: npx electron-builder --linux dir)');
  const args = ['--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + DATA];
  // Linux CI has no display; Windows and macOS runners have a desktop session, so the app starts
  // directly there.
  proc =
    process.platform === 'linux'
      ? spawn('xvfb-run', ['-a', '--server-args=-screen 0 1280x900x24', BIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn(BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', c => (log += c));
  proc.stderr.on('data', c => (log += c));

  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      const list = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json/list'));
      target = list.find(t => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) {}
  }
  if (!target) fail('the window never opened\n' + log.slice(-800));

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => {
    ws.addEventListener('open', ok);
    ws.addEventListener('error', no);
  });
  let idc = 1;
  const call = (method, params) =>
    new Promise(res => {
      const id = idc++,
        h = e => {
          const m = JSON.parse(e.data);
          if (m.id === id) {
            ws.removeEventListener('message', h);
            res(m);
          }
        };
      ws.addEventListener('message', h);
      ws.send(JSON.stringify({ id, method, params }));
    });
  await call('Runtime.enable', {});
  const pageErrors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails || {};
      pageErrors.push(String((d.exception && d.exception.description) || d.text || '').slice(0, 200));
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      pageErrors.push(
        m.params.args
          .map(a => a.value || a.description || '')
          .join(' ')
          .slice(0, 200)
      );
  });

  const evaluate = async expr => {
    const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    const d = r.result && r.result.exceptionDetails;
    if (d) throw new Error('the page threw: ' + String((d.exception && d.exception.description) || d.text || 'no detail').slice(0, 300));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  // The page script has finished starting when the shell the user sees is there: the nav is
  // built and the home view has drawn. Its modules keep their state to themselves, so this is
  // read off the DOM rather than off a global.
  let ready = false;
  for (let i = 0; i < 40 && !ready; i++) {
    ready = await evaluate(
      "document.readyState==='complete' && document.querySelectorAll('[data-nav]').length>=6 && !!document.querySelector('#v-home') && document.querySelector('#v-home').children.length>=3"
    );
    await sleep(250);
  }
  if (!ready) fail('the page script never finished starting\n' + log.slice(-800));

  const info = JSON.parse(
    await evaluate(`(async()=>JSON.stringify({
    // F03: the page holds no token. What has to be true is that the page can reach its own API,
    // which is the app's session adding the header - so that is what is measured here.
    api: await fetch('/api/info').then(r => r.status).catch(() => 0),
    pageHasToken: /cl-token/.test(document.documentElement.outerHTML),
    version: (document.querySelector('meta[name=cl-version]')||{}).content || '',
    games: document.querySelectorAll('#recent .rc').length
  }))()`)
  );
  // F12: the app has to report the version it was built as. An installer that ships one number in
  // package.json and shows another in the window is a release that cannot be told apart from the
  // one before it, and this test used to print the version without ever checking it.
  const pkgVersion = require('../package.json').version;
  if (info.version !== pkgVersion) fail('the page reports version ' + JSON.stringify(info.version) + ' but package.json says ' + pkgVersion);
  if (info.api !== OK_STATUS) fail('the page cannot reach its own API: ' + JSON.stringify(info));
  if (info.pageHasToken) fail('the page carries a token it should not have: ' + JSON.stringify(info));
  if (pageErrors.length) fail('the page recorded errors: ' + JSON.stringify(pageErrors.slice(0, 3)));

  const eng = await evaluate(`(async()=>{try{
    const j=await (await fetch('/api/info')).json();
    return j.name||'?';
  }catch(e){return 'error '+e.message}})()`);
  if (!/^Stockfish/.test(String(eng))) fail('the bundled engine did not answer: ' + eng);

  const engineFiles = await evaluate("(async()=>{const r=await fetch('/engine/sf10.js',{method:'HEAD'});return r.status})()");
  if (engineFiles !== 200) fail('the page cannot fetch its fallback engine files: ' + engineFiles);

  // The analysis itself, through the page: parse a PGN, run the engine, judge every move. This
  // is the whole pipeline in one check, and it is the one that catches a page-side refactor that
  // throws halfway through (a variable that went missing still compiles).
  // Paste a game and press Analyse. The click gets its own evaluate: the app answers it
  // synchronously, and a dead button is worth telling apart from a slow analysis.
  const started = await evaluate(`(()=>{
    document.querySelector('#pgn').value='[White "Smoke"]\\n[Black "Test"]\\n\\n1. e4 e5 *';
    document.querySelector('#go').click();
    return document.body.className;
  })()`);
  if (!/analysing/.test(String(started))) fail('the Analyse button did nothing (body class "' + started + '")');
  const analysed = await evaluate(`(async()=>{
    for(let i=0;i<120;i++){
      await new Promise(r=>setTimeout(r,500));
      const bad=(document.body.textContent.match(/Error:[^\\n]{0,90}/)||[''])[0];
      const sum=document.querySelector('#p-sum'), gh=document.querySelector('#gh');
      const open=gh&&gh.querySelector('.sm')?gh.querySelector('.sm').textContent.trim():'';
      const judged=sum?/%/.test(sum.textContent):false;   // an accuracy figure means the moves were judged
      // The analysis is what is under test: the game view on screen with an accuracy figure in it.
      // The opening name is a bonus that needs a book and a nameable game, so waiting on it turns a
      // slow book into a false failure.
      const gameOpen=[...document.querySelectorAll('.view')].some(v=>v.id==='v-game'&&!v.hidden);
      if(judged&&gameOpen) return JSON.stringify({moves:document.querySelectorAll('#p-mv *').length,open,bad});
      if(bad) return JSON.stringify({error:bad});
    }
    const dump=JSON.stringify({sum:(document.querySelector('#p-sum')||{}).textContent||'',msg:(document.querySelector('#msg')||{}).textContent||'',gh:(document.querySelector('#gh')||{}).textContent||'',view:[...document.querySelectorAll('.view')].filter(v=>!v.hidden).map(v=>v.id).join(',')});
    return JSON.stringify({error:'analysis did not finish in a minute: '+dump.slice(0,400)});
  })()`);
  let a;
  try {
    a = JSON.parse(analysed);
  } catch (e) {
    a = { error: 'no answer from the page: ' + analysed };
  }
  if (a.error) fail('the analysis did not run: ' + a.error);
  if (a.bad) fail('the analysis reported an error: ' + a.bad);
  if (!(a.moves >= 2)) fail('the move list is empty after the analysis: ' + a.moves);

  console.log(
    'SMOKE OK: page ' +
      info.version +
      ', api ' +
      info.api +
      ' with no token in the page, engine ' +
      eng +
      ', ' +
      info.games +
      ' games, analysed 2 moves (' +
      (a.open || 'no opening') +
      '), no errors'
  );
  ws.close();
  proc.kill('SIGKILL');
  // Windows keeps the profile's leveldb files open for a moment after the process dies, so the
  // delete throws EBUSY. The smoke has already passed at this point; cleaning up its temp folder
  // must not turn a green run red. Retry briefly, then leave it to the runner.
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(DATA, { recursive: true, force: true });
      break;
    } catch (e) {
      await sleep(200);
    }
  }
  await sleep(200);
  process.exit(0);
})().catch(e => fail((e && e.stack) || String(e)));
