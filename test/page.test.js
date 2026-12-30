'use strict';
// The page is a lot of JavaScript inside index.html with no build step, so a stray brace is a
// blank window and nothing catches it before a user does. This compiles the inline blocks, and
// drives the page's own PGN parser against the chess.js that ships in the same file.
const test = require('node:test'),
  assert = require('node:assert');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const { execFileSync } = require('node:child_process');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
// chess.js is its own file now, served at /vendor/chess.js; the page's other inline script stays here.
const CHESS_SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'chess.js'), 'utf8');

test('every script the page runs parses, and none of them is inline', () => {
  assert.equal(blocks.length, 0, 'the page has no inline script left');
  for (const src of [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map(m => m[1])) {
    // One copy of the import logic is shared with the server, so it is served from src/, not app/.
    const file =
      src === '/implib.js' ? path.join(__dirname, '..', 'src', 'server', 'import', 'normalize.js') : path.join(__dirname, '..', 'app', src.replace(/^\//, ''));
    assert.ok(fs.existsSync(file), src + ' is a file the page loads');
  }
  // A stray brace in either of these is a blank window, so both are compiled here.
  assert.doesNotThrow(() => new vm.Script(CHESS_SRC, { filename: 'app/vendor/chess.js' }), 'the vendored chess.js parses');
  // The renderer is ES modules now, so each one is compiled the way the browser will compile it:
  // node --check reads app/package.json and parses the file as a module, imports and all.
  for (const f of ['js/domain/judge.js', 'js/domain/explain.js', 'js/domain/openings.js', 'js/domain/stats.js', 'clui.js', 'app.js', 'js/main.js']) {
    const file = path.join(__dirname, '..', 'app', f);
    assert.doesNotThrow(
      () =>
        execFileSync(process.execPath, ['--input-type=module', '--check'], {
          input: fs.readFileSync(file),
          stdio: ['pipe', 'pipe', 'pipe'],
          timeout: 30000,
          killSignal: 'SIGKILL'
        }),
      f + ' parses as a module'
    );
  }
});

test('the judgement maths is a separate module the page script imports', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.match(app, /^import \{[^}]*\} from '\.\/js\/domain\/judge\.js';$/m, 'app.js imports the judgement maths');
  assert.ok(!/\bMODE\b/.test(app), 'the dead MODE branches are gone');
  assert.ok(html.includes('<script type="module" src="/js/main.js"></script>'), 'the page has one module entry and nothing else to boot');
  const apiLayer = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'services', 'api.js'), 'utf8');
  // F03 reversed this: the page holds no token at all now. The desktop app's session adds the
  // header, a browser gets an HttpOnly cookie, and nothing served can leak either.
  assert.ok(!/x-cl-token/.test(apiLayer), 'the page sends no token of its own');
  assert.ok(!/cl-token/.test(html), 'and the page carries none to send');
  const a = require('../app/js/domain/judge.js');
  for (const k of ['winPct', 'accPct', 'lossPct', 'judgeOne', 'gameAccuracy', 'cpEq']) assert.equal(typeof a[k], 'function', k + ' is exported');
});

// chess.js is the page's vendor script and the parser is app/js/domain/pgn.js: the test loads
// chess.js into a context the way the page does, then requires the parser module.
function pageContext() {
  // chess.js is the page's vendor script and the parser reads it from the global scope, so the
  // test loads chess.js the same way and then requires the parser module itself.
  const ctx = { console, module: { exports: {} }, exports: {} };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const chess = CHESS_SRC;
  assert.ok(chess, 'chess.js is in the page');
  vm.runInContext(chess, ctx);
  const Chess = ctx.Chess || ctx.module.exports.Chess;
  assert.equal(typeof Chess, 'function', 'chess.js loaded');
  globalThis.Chess = Chess;
  return require('../app/js/domain/pgn.js');
}

test('parse() reads a PGN into positions and moves', () => {
  const ctx = pageContext();
  const P = ctx.parse('[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 *');
  assert.equal(P.moves.length, 5);
  assert.equal(P.fens.length, 6, 'one position before the first move, then one per move');
  assert.equal(P.moves[0].san, 'e4');
  assert.equal(P.moves[2].san, 'Nf3');
  assert.equal(P.moves[0].uci, 'e2e4');
  assert.equal(P.moves[1].color, 'b');
  assert.equal(P.fens[0], 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
});

test('parse() accepts the castling some exporters write with zeros', () => {
  const ctx = pageContext();
  const P = ctx.parse('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0 *');
  assert.equal(P.moves.length, 7);
  assert.equal(P.moves[6].san, 'O-O', 'the zero form is normalised to the letter form');
});

test('parse() says the PGN is bad instead of throwing something unreadable', () => {
  const ctx = pageContext();
  assert.throws(() => ctx.parse('this is not a game'), /Invalid or empty PGN/);
  assert.throws(() => ctx.parse(''), /Invalid or empty PGN/);
});

test('the page scripts are files the browser can cache, not inline text', () => {
  for (const f of ['app.js', 'clui.js']) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
    assert.ok(code.length > 1000, f + ' has the page code');
    assert.ok(!code.includes('%%TOKEN%%'), 'no token placeholder left in ' + f);
    assert.ok(!/\bwindow\.[A-Za-z_$]+\s*=/.test(code), 'no window property is assigned by ' + f);
  }
});

// The connection check shipped in 4.2.1 and was dropped by accident: the import error box tells the
// reader what went wrong, and this is the one button that answers "is it me or them". It went missing
// once already and only the packaged-app gate noticed, so the page's own suite holds it now.
test('Settings still offers the connection check, and the click goes through the server net layer', () => {
  const set = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'settings.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.match(set, /data-set="netcheck:1"/, 'the button is in the About card');
  assert.match(set, /id="netchktxt"/, 'and it has a line to put the answer on');
  assert.match(app, /k==='netcheck'/, 'the click is handled');
  assert.match(app, /api\('\/api\/netcheck'\)/, 'by asking the server, which uses the app\u2019s own net layer');
  assert.match(app, /chesscom.*lichess|lichess.*chesscom/, 'and both hosts are reported');
});

// The flag sits in front of a name, and which side of it the name lands on depends on the direction
// the row runs: an inline-end margin put the gap on the wrong side in Arabic and the flag touched the
// name. A physical margin on both sides keeps the gap whichever way the row runs.
test('a flag keeps its gap from the name in either direction', () => {
  const flagSrc = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'ui', 'flag.js'), 'utf8');
  assert.match(flagSrc, /margin:0 6px/, 'the gap is physical, not logical');
  assert.ok(!/margin-inline-(start|end):6px/.test(flagSrc), 'and not one-sided');
});

test('the analysis page has no predicted-line strip above the verdict list', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  // The strip was a hint line ("الخط المتوقع — اضغط على أي حركة") and a row of move chips. He does
  // not want it on the page, so the hint text and the chip row are gone; the line itself (LN) stays,
  // because the board still draws its arrow from it.
  assert.ok(!/الخط المتوقع|Expected line/.test(app), 'the hint line is gone');
  assert.ok(!/اضغط على أي حركة|tap any move/.test(app), 'and its caption');
  assert.ok(!/data-var="\$\{i\+1\}"/.test(app), 'and the row of move chips');
  assert.match(app, /function chips\(\)\{const e=\$\('#ln'\);if\(!e\|\|EX\.on\)return;e\.innerHTML=''\}/, 'chips() clears the explorer-owned box instead of filling it');
});

test('the play board draws the analysis page marks, not a second icon set', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const board = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'board', 'view.js'), 'utf8');
  // One icon set: the verdict's own disc and glyph, the way the analysis board draws it.
  assert.match(app, /return \{sq:ex\.lm\.to,k:mark\};/, 'the play board badge carries the verdict key');
  assert.match(app, /check:st\.check,badge:evb,end:endKey/, 'and is handed to the board as a badge');
  assert.ok(!/check:st\.check,evb,end:endKey/.test(app), 'not as the old sprite pill');
  assert.match(board, /o\.badge&&n===o\.badge\.sq/, 'the board draws a badge as the coloured disc');
});

test('F flips the free board, not only the analysis game', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  // The shortcut list documents F as "Flip the board" and the free board prints that hint beside its
  // own flip button, but the dispatcher refused every game key unless a game was open, so F did
  // nothing on that screen. The board route is allowed through for this one key.
  assert.match(app, /\(hit\.id==='flip'&&VIEW==='board'\)/, 'the flip key is let through on the board route');
  assert.match(app, /flip:\(\)=>\{if\(VIEW==='board'\)\{BV\.flip=!BV\.flip;renderBoard\(\);return\}/, 'and it flips that board, not a game that is not open');
});

test('a finished position on the free board says so, and stops taking moves', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const view = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'board', 'view.js'), 'utf8');
  // Check detection already worked; the mate itself was only a badge and a sound, so the board sat
  // there with a mated king and nothing that said the game had ended.
  assert.match(view, /in_checkmate\(\)\)o\.end=\{w:g\.turn\(\)==='w'\?'b':'w',k:'mate'\}/, 'mate is detected');
  assert.match(app, /if\(end\)\{this\.note=endText\(end\);this\.endNote=true\}/, 'the move that ends the game writes the result on the note line');
  assert.match(app, /EB\.note=e0\?endText\(e0\):/, 'and a position that is already over says so when play starts');
  assert.match(app, /function endText\(end\)\{/, 'one function words the result');
});

test('the mistakes player filter actually filters', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  // The segmented control was drawn and wired to nothing: pressing a side moved no state, so the list
  // under it never changed. The press answers in the store, where the state lives.
  assert.match(app, /closest\('[^']*\[data-ms\][^']*'\);if\(!b\)return;/, 'the press is accepted by the page handler');
  assert.match(app, /if\(d\.ms\)\{setMineSide\(d\.ms==='b'\?'b':d\.ms==='w'\?'w':'both'\);renderMis\(\);return\}/, 'and it moves the state the list reads');
});

test('the piece that is about to be taken is ringed, not left bare', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'base.css'), 'utf8');
  const view = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'board', 'view.js'), 'utf8');
  // A capture target is marked `tc` on its own, without `t`, so the old rule inherited nothing and drew
  // no box: the capture squares showed nothing at all, which is what he reported.
  assert.match(view, /o\.tg&&o\.tg\.has\(n\)\?\(p\?' tc':' t'\)/, 'a square holding a piece gets tc alone');
  // The ring is drawn in the piece's own space, from the glyph's own box: a ring measured from the
  // square is off-centre against every piece by a different amount, because the sprite's glyphs are
  // not centred in their 50x50 box.
  assert.match(view, /const RING=\{P:\[25,27\.96/, 'the glyph boxes are the sprite\'s own');
  assert.match(view, /class="tcr" cx="\$\{r\[0\]\}" cy="\$\{r\[1\]\}"/, 'the ring takes the glyph centre');
  assert.match(css, /\.tcr\{fill:none;stroke:/, 'and it is drawn as a ring in that space');
});

test('deleting a game asks him first, in the app, with yes and no', () => {
  const lib = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'library.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  // He asked for two things in one message: the press must work, and it must ask before anything goes.
  // The undo bar answered the first and not the second.
  assert.match(lib, /hooks\.confirmDelete\(b\.dataset\.del \|\| ''\)/, 'the press asks, it does not delete');
  assert.ok(!/function libDelete\(/.test(lib), 'and the undo-bar delete is gone, not left beside the question');
  assert.match(app, /wireLibrary\(\{syncNav:syncNavGame,confirmDelete:dlgDelete\}\)/, 'the library asks through the app\'s own dialog');
  assert.match(app, /data-dlgclose data-autofocus>\$\{DLG_T\('لا','No'\)\}/, 'no is the button under the cursor');
  assert.match(app, /data-ok>\$\{DLG_T\('نعم','Yes'\)\}/, 'and yes is the one that deletes');
});

test('the library fills in the flags of rows stored before the country was kept', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const blk = app.slice(app.indexOf('async function backfillCountries()'), app.indexOf('async function backfillCountries()') + 6000);
  assert.ok(blk, 'the pass exists');
  assert.match(blk, /\/api\/players\?site=\$\{site\}&names=/, 'it asks the app\'s own server for the names it holds');
  // Nothing is written from a guess: a country is filled in only from an answer the cache already has,
  // so a name the server could not find stays empty and the pass keeps its turn for a later launch.
  assert.match(blk, /in cache\)\)\{r\.g\.wc=cache\[/, 'a country comes from a remembered answer, not from a guess');
  assert.match(blk, /status===429\|\|er\.code==='rate_limited'/, 'a 429 parks the pass instead of failing it');
  assert.match(blk, /localStorage\.setItem\(CC_PARK,String\(Date\.now\(\)\+10\*60\*1000\)\)/, 'for ten minutes');
  assert.match(app, /route\('home'\);loadSounds\(\);backfillCountries\(\)/, 'and it runs once at start-up, off the first paint');
});

test('the tools tab opens on its tools, not on a training card', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const tools = app.slice(app.indexOf('function renderTools()'), app.indexOf('function renderTools()') + 3000);
  // He asked for the training card in the Tools tab to go. Training belongs where the mistakes are,
  // and the card only repeated the mistakes tab's own button above the tools the tab is named for.
  assert.ok(!/trainCard/.test(tools), 'no training card is built in the tools tab');
  assert.match(tools, /panelEl\('tl'\)\.innerHTML=\n  `<div class="gr">`\+/, 'the tab starts with its rows');
  // The mistakes tab keeps its own button, and the press still has a handler behind it.
  assert.match(app, /data-act="train"/, 'the mistakes tab still offers training');
  assert.match(app, /a==='train'\).*startRetry\(misList\(\)\)/, 'and the press starts it');
});

test('a saved game keeps both countries, and its library card draws one', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const lib = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'library.js'), 'utf8');
  // The import answer carries each player's country. It reached the analysis and was dropped at save
  // time, so every stored row fell back to a pawn for good. The save writes both sides now.
  assert.match(app, /cc:\{w:g\.w\.c\|\|'',b:g\.b\.c\|\|''\}/, 'the analysis is handed both countries');
  assert.match(app, /wc:\(cc0\.cc\|\|\{\}\)\.w\|\|'',bc:\(cc0\.cc\|\|\{\}\)\.b\|\|''/, 'and the saved game keeps them');
  assert.match(app, /me:cc0\.me\|\|''/, 'and which side was his, so a card knows whose flag to draw');
  assert.match(lib, /function oppCountry\(e,c\)\{if\(!c\)return '';return c==='w'\?String\(e\.bc\|\|''\):String\(e\.wc\|\|''\)\}/, 'the card reads the opponent side');
  assert.match(lib, /\$\{flag\(oppCountry\(e,c\)\)\}/, 'and draws the flag in front of the name');
});

test('a library renamed by the old import is repaired back to its own account', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  // The import search used to write the looked-up name into SET.me, so a reader's own account could
  // end up being the friend he searched for. His own account is the one that plays in his library.
  assert.match(app, /function repairOwnAccount\(\)\{/, 'the repair exists');
  assert.match(app, /if\(!cur\|\|names\.has\(cur\)\)continue;/, 'a name that plays in the library is left alone');
  // The library's size proves nothing, so it decides nothing: the repair runs on proof that the stored
  // name is one our search wrote, and leaves the account alone when there is no such proof.
  assert.match(app, /searched\[s\]\|\|''\)\.toLowerCase\(\)===cur/, 'a searched name is proof we wrote it');
  assert.ok(!/bestN>=10/.test(app), 'and the number of games no longer decides a repair');
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  assert.match(imp, /SET\.searched=\{\.\.\.\(SET\.searched\|\|\{\}\),\[ISITE\]:u\.toLowerCase\(\)\}/, 'every search is written down as a search');
  assert.match(app, /if\(repairOwnAccount\(\)\)store\.set\(\)/, 'the repair is saved once at start');
});

test('a wait draws a spinner, not an empty box', () => {
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  const lib = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'library.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'base.css'), 'utf8');
  // .dlgsp was used in five loading places and had no rule at all, so every wait looked like an
  // empty screen. The app already had one spinner - .sp - and the waits use it now.
  assert.match(css, /\.sp\{[^}]*animation: spin/, 'the shared spinner turns');
  assert.match(imp, /<div class="empty"><span class="sp"><\/span><\/div>/, 'the import list shows it while the games come');
  assert.ok(!/id="impsearch"><span class="dlgsp"/.test(imp), 'and so does the older-games search');
  assert.match(lib, /else if\(!DB\.loaded\)\{[\s\S]{0,400}class="sp"/, 'the library shows it until the store has loaded');
});

test('a settings control answers in place, so its transition can run', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'settings.css'), 'utf8');
  const ios = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'ios.css'), 'utf8');
  // The switch and the swatches had transitions all along; the click rebuilt the card, so the element
  // that carried the transition was replaced by one born in its final state and nothing moved.
  assert.match(ios, /\.sw\{[^}]*transition:background-color var\(--m-base\)/, 'the switch has a transition');
  assert.match(css, /\.bsw\{[^}]*transition:outline-color var\(--m-base\)/, 'and so do the swatches');
  assert.match(app, /else if\(k==='snd'\)\{SET\.snd=v==='1';b\.classList\.toggle\('on',SET\.snd\)/, 'the switch toggles on the element that is on screen');
  assert.match(app, /else if\(k==='board'\)\{SET\.board=v;\$\$\('#v-set \.bsw'\)\.forEach/, 'and the swatch ring moves between the elements that are there');
  assert.match(app, /b\.dataset\.set='snd:'\+\(SET\.snd\?0:1\);store\.set\(\)\.catch\(\(\)=>\{\}\);return\}/, 'without a re-render behind it');
});

test('the speed names come from one table, in the reader\'s language', () => {
  const fmt = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'util', 'format.js'), 'utf8');
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  // Two copies of the same four words is how one of them ends up printed in the other language.
  assert.match(fmt, /export const fmtName = k => \(FMT_LABEL\[k\] \? L\(FMT_LABEL\[k\]\[0\], FMT_LABEL\[k\]\[1\]\) : ''\)/, 'one table and one reader');
  assert.ok(!/TC_LABEL/.test(imp), 'the import screen keeps no second copy');
  assert.match(imp, /label: fmtName\(k\)/, 'and asks the shared one');
  // The profile card is drawn from the last answer every time the page is drawn, so a language
  // change cannot leave an Arabic rating line on an English screen.
  assert.match(imp, /export function paintProfile\(\)/, 'the card can be repainted');
  assert.match(imp, /export function renderGames\(head\)\{\n paintProfile\(\);/, 'and is repainted with the list');
});

test('the volume fill eases instead of stepping', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'settings.css'), 'utf8');
  // A gradient cannot interpolate, so the fill used to jump. The percentage is a declared property
  // now, which makes it animatable, and the slider eases it on the app's own curve.
  assert.match(css, /@property --volp\{syntax:'<percentage>'/, 'the fill length is an animatable value');
  assert.match(css, /transition:--volp var\(--m-base\) var\(--m-move\)/, 'and the slider transitions it');
});

test('no two filter chips read the same', () => {
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  // "All 232" appeared twice in one row, once for the speed and once for the result: two chips with
  // the same words and the same number read as a bug even when the counts happen to match.
  assert.match(imp, /label: L\('كل السرعات', 'All speeds'\)/, 'the speed group names itself');
  assert.match(imp, /one\('all', L\('كل النتائج', 'All results'\)\)/, 'and so does the result group');
  assert.ok(!/label: L\('الكل', 'All'\)/.test(imp), 'and no chip is left as a bare All');
});

test('the import list opens with ten games and adds ten a press', () => {
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  // Forty rows built before the page could paint was a long build on his machine; he asked for a short
  // list with a button that brings the rest.
  assert.match(imp, /let IMPWIN=10;/, 'ten to start');
  assert.match(imp, /const IMPSTEP=10;/, 'and ten a step');
  assert.match(imp, /moreOf\(Math\.min\(IMPSTEP, left\)/, 'the button offers a step, not the whole library');
  // The press is answered where the list's own window lives; the handler in app.js was incrementing
  // a different module's variable of the same name, which is why the list never grew.
  assert.match(imp, /t\.closest\('\[data-impmore\]'\)\) \{ IMPWIN \+= IMPSTEP; renderGames\(\); return; \}/, 'and each press adds one step');
  assert.ok(!/impmore\)\{IMPWIN\+=/.test(app), 'app.js no longer touches the import window');
  assert.ok(!/IMPWIN=40/.test(imp), 'nothing still opens with forty');
});

test('the flag stays with the name in both directions', () => {
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  // The flag sat beside an isolated name, so it swapped sides with the page direction: right of the
  // name in Arabic, left of it in English. Inside the name's own isolation it belongs to the name and
  // stays where it is in both.
  // The cell that shortens holds the name alone now, with the rating beside it as its own box, so the
  // assertion names the group the same way the row is written: picture, flag, then the name cell, in
  // that order and in the same line.
  assert.match(imp, /\$\{avatar\(who\.n,who\.a\)\}\$\{mark\}\$\{cell\}/, 'the picture and the flag travel with the name in one group');
  assert.match(imp, /<span class="nm el"><bdi>\$\{esc\(who\.n\|\|'\?'\)\}<\/bdi>/, 'and the name is the box that shortens, not the rating beside it');
  assert.match(imp, /const mark=who\.c\?flag\(who\.c\):/, 'a known country draws its flag');
  assert.match(imp, /u2013<\/span>/, 'and an unknown one draws a neutral dash, never a placeholder flag');
});

test('a row always has something in the flag slot, and no code draws a black box', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'ui', 'flag.js'), 'utf8');
  // IL draws the plain black flag by his own decision, stated on record: he stands with the Palestinian
  // cause and does not want Israel's flag in his app. It is a product decision, not a fault, and no
  // cleanup of special cases may remove it; this test holds the decision where it lives.
  assert.match(src, /const BLACK = 'il'/, 'IL is the one code with a decision behind it');
  assert.match(src, /c === BLACK \? '_black' : c/, 'and it draws the black file');
  assert.match(src, /src="assets\/flags\/\$\{file\}\.svg"/, 'every other code draws its own file');
  // A row with no country, an unknown code, or a failed image keeps the app's pawn, so the slot is
  // never an empty gap (item 20's rule, applied to the flag column).
  assert.match(src, /return `<span class="flgn"[^`]*\$\{pawnMark\(13\)\}<\/span>`/, 'a missing flag draws the pawn');
  assert.match(src, /classList\.contains\('flg'\)/, 'and an image that fails to load becomes the pawn too');
});

test('the site switch has something to fade with', () => {
  // app.js adds this class and replaces the list after it. A class with no rule is a no-op, and the
  // switch is one frame again - which is what it was before the motion pass.
  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'shell.css'), 'utf8');
  assert.match(css, /\.impfade\{animation:impfade-out var\(--m-fast\)/, 'the class the switch adds is styled');
  const tokens = fs.readFileSync(path.join(__dirname, '..', 'app', 'css', 'tokens.css'), 'utf8');
  const fast = Number((tokens.match(/--m-fast:\s*(\d+)ms/) || [])[1]);
  const page = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const hold = Number((page.match(/gl\.classList\.add\('impfade'\)[\s\S]{0,400}?\},(\d+)\)/) || [])[1]);
  assert.ok(fast > 0 && hold >= fast, 'the list outlives its fade: ' + hold + 'ms hold, ' + fast + 'ms fade');
});

test('the import list arrives one row at a time', () => {
  // The rows are drawn inside the list's own <div class="gr">, so a stagger that looks for the direct
  // children of #gl matches nothing and the list lands in one frame. The selector and the row's own
  // class are held together here, because they have to agree for the stagger to exist at all.
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  assert.match(imp, /class="ro k impg"/, 'the row carries its own class');
  assert.match(imp, /querySelectorAll\('#gl \.ro\.k\.impg'\)/, 'and the stagger looks for exactly that');
  assert.match(imp, /classList\.add\('stg'\)/, 'each row takes the staggered rise');
  // and the settle has to be inside the render: at the top level of the module it runs once, on an
  // empty list, and every list after that lands in one frame again.
  assert.match(imp, /function renderGames\([\s\S]*?\n settle\(\);\}/, 'the list settles inside its own render');
});

test('a game card in the import list answers the mouse', () => {
  // The row is a div that carries data-open-card, and the delegated handler only starts from the
  // elements in its own selector list. The row was not in it, so a press on an imported game did
  // nothing at all - the row looked pressable, hovered like a control and was dead.
  const page = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.match(page, /closest\('button,a\[data-nav\],\[data-set\],\[role="button"\],\[data-i\],\[data-act\],\[data-del\],\[data-ms\],\[data-open-card\]'\)/, 'the handler starts from the import row');
  const imp = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'views', 'import.js'), 'utf8');
  assert.match(imp, /data-open-card="\$\{done\?esc\(done\.id\):''\}"/, 'and the row is the thing that carries it');
});

test('the board width one file adds is the width the other subtracts', () => {
  // clui.js reports #v-game .gm as 432px wider than it is, and app.js takes 432 back off before it
  // sizes the board. Two halves of one measurement in two files, with nothing but the number tying
  // them together: change one and the board is 432px out. This fails if either moves alone.
  const clui = fs.readFileSync(path.join(__dirname, '..', 'app', 'clui.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const added = /\.width\+(\d+)/.exec(clui);
  const taken = /getBoundingClientRect\(\)\.width\)-(\d+)/.exec(app);
  assert.ok(added, 'clui.js still widens the game canvas it reports');
  assert.ok(taken, 'app.js still takes that width back off');
  assert.equal(added[1], taken[1], 'the two halves of the board measurement disagree');
});
