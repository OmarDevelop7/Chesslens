'use strict';
// Open the packaged app and check it is really the app: the window loads, the page script ran, the
// server answered with a token, and the bundled engine is there. This is the check that would
// have caught a module missing from package.json's files list, which no unit test can see.
//   node scripts/smoke-packaged.js [path-to-binary]
const { spawn } = require('child_process');
const http = require('http'), path = require('path'), fs = require('fs'), os = require('os');

const BIN = process.argv[2] || path.join(__dirname, '..', 'dist', 'linux-unpacked', 'chesslens');
const PORT = 9411;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-smoke-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej));

const fail = msg => { console.error('SMOKE FAILED: ' + msg); try { proc.kill('SIGKILL'); } catch (e) {} process.exit(1); };
let proc;

(async () => {
  if (!fs.existsSync(BIN)) fail('no binary at ' + BIN + ' (build it first: npx electron-builder --linux dir)');
  const args = ['--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + DATA];
  proc = spawn('xvfb-run', ['-a', '--server-args=-screen 0 1280x900x24', BIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', c => log += c);
  proc.stderr.on('data', c => log += c);

  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try { const list = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json/list')); target = list.find(t => t.type === 'page' && /index\.html/.test(t.url)); } catch (e) {}
  }
  if (!target) fail('the window never opened\n' + log.slice(-800));

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no); });
  let idc = 1;
  const call = (method, params) => new Promise(res => {
    const id = idc++, h = e => { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', h); res(m); } };
    ws.addEventListener('message', h); ws.send(JSON.stringify({ id, method, params }));
  });
  await call('Runtime.enable', {});

  const evaluate = async expr => {
    const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  // the page script builds DB and reads the token from the page the server sent
  let ready = false;
  for (let i = 0; i < 40 && !ready; i++) { ready = await evaluate("typeof DB!=='undefined' && typeof TOKEN==='string' && TOKEN.length>0"); await sleep(250); }
  if (!ready) fail('the page script never finished starting\n' + log.slice(-800));

  const info = JSON.parse(await evaluate("JSON.stringify({ token: TOKEN.length, version: VERSION, games: DB.games.length, errs: ERRS.slice(0,3) })"));
  if (info.token < 32) fail('no API token reached the page: ' + JSON.stringify(info));
  if (info.errs.length) fail('the page recorded errors: ' + JSON.stringify(info.errs));

  const eng = await evaluate("(async()=>{try{const j=await api('/api/info');return j.name||'?'}catch(e){return 'error '+e.message}})()");
  if (!/^Stockfish/.test(String(eng))) fail('the bundled engine did not answer: ' + eng);

  const engineFiles = await evaluate("(async()=>{const r=await fetch('/engine/sf10.js',{method:'HEAD'});return r.status})()");
  if (engineFiles !== 200) fail('the page cannot fetch its fallback engine files: ' + engineFiles);

  // The analysis itself, through the page: parse a PGN, run the engine, judge every move. This
  // is the whole pipeline in one check, and it is the one that catches a page-side refactor that
  // throws halfway through (a variable that went missing still compiles).
  const analysed = await evaluate(`(async()=>{
    const p='[White "Smoke"]\\n[Black "Test"]\\n\\n1. e4 e5 *';
    document.querySelector('#pgn').value=p; document.querySelector('#go').click();
    for(let i=0;i<240;i++){
      await new Promise(r=>setTimeout(r,500));
      const bad=(document.body.textContent.match(/Error:[^\\n]{0,90}/)||[''])[0];
      if(typeof R!=='undefined'&&R&&R.length===2) return JSON.stringify({moves:P.moves.length,judged:R.length,open:P.open||'',bad});
      if(bad) return JSON.stringify({error:bad});
    }
    return JSON.stringify({error:'analysis did not finish in 2 minutes'});
  })()`);
  let a;
  try { a = JSON.parse(analysed); } catch (e) { a = { error: 'no answer from the page: ' + analysed }; }
  if (a.error) fail('the analysis did not run: ' + a.error);
  if (a.bad) fail('the analysis reported an error: ' + a.bad);
  if (a.judged !== 2) fail('the game has 2 moves but ' + a.judged + ' were judged');

  console.log('SMOKE OK: page ' + info.version + ', token ' + info.token + ' chars, engine ' + eng + ', ' + info.games + ' games, analysed 2 moves (' + (a.open || 'no opening') + '), no errors');
  ws.close(); proc.kill('SIGKILL');
  fs.rmSync(DATA, { recursive: true, force: true });
  await sleep(200);
  process.exit(0);
})().catch(e => fail(e && e.stack || String(e)));
