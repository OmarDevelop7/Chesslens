// Reading a game out of PGN text, and the material count the board shows.
//
// Pure: the only thing it needs is chess.js, which the page loads as a classic vendor script
// before the modules, so the class is read from the global scope when a game is parsed rather
// than at import time (that also lets node test this file by setting globalThis.Chess).

import { L } from '../i18n/index.js';

// The king is worth nothing, and it has to be in here: mat() sums every piece on the board, so a
// missing entry made the sum NaN for any position that has a king, which is every position. The
// comparison that decides a sacrifice then read NaN <= NaN - 2, always false, and no move could
// ever be called brilliant.
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * A parsed game: every position, every move, and the header the PGN carried.
 * The page annotates the game it parsed with things the PGN did not carry: the library id it came
 * from, its own PGN text, the opening it was recognised as, and the accuracy it was given. They are
 * optional because a game pasted into the box has none of them.
 * @typedef {{fens:string[], moves:{san:string,cap:string|undefined,from:string,to:string,color:string,uci:string}[], hd:Record<string,string>, meta:Record<string,any>, id?:string, pgn?:string, open?:string, winW?:number, acc?:{w:number,b:number}}} Game
 */
/** @returns {Game} */
export function parse(txt){
 const Chess = globalThis.Chess;
 // A file saved by Notepad (or copied out of one) starts with a byte-order mark. chess.js reads it
 // as part of the first tag, load_pgn returns false, and the reader was told their own good game
 // was invalid. It also hid the [Event] of the first game from the multi-game check below.
 txt=String(txt).replace(/^\uFEFF+/,'');
 // Some exporters write castling with zeros; chess.js only accepts O-O. Normalise first.
 txt=txt.replace(/\b0-0-0\b/gi,'O-O-O').replace(/\b0-0\b/gi,'O-O');
 // The header block has to end with an empty line. A file that leaves it out read every move as a
 // tag and was refused as invalid, which is the same wrong answer for a perfectly good game.
 txt=blankLineAfterHeaders(txt);
 // One PGN, one game. chess.js keeps the last game of a file that holds several and drops the rest
 // without a word, so a reader could end up analyzing a game they never chose. Refused instead,
 // before anything is loaded, and nothing of the file is kept.
 const games=(txt.match(/^[ \t]*\[Event\s+"/gmi)||[]).length;
 if(games>1)throw new Error(L('هذا الملف يحتوي على أكثر من لعبة. افتح لعبة واحدة في كل مرة.','This file holds more than one game. Open one game at a time.'));
 const bad=()=>new Error(L('ملف PGN غير صالح أو فارغ. تأكد من نسخه كاملًا.','Invalid or empty PGN. Make sure you copied it completely.'));
 const g=new Chess();if(!g.load_pgn(txt,{sloppy:true})||!g.history().length)throw bad();
 const hd=g.header(),b=hd.FEN?new Chess(hd.FEN):new Chess(),fens=[b.fen()],moves=[];
 for(const m of g.history({verbose:true})){const r=b.move({from:m.from,to:m.to,promotion:m.promotion});
  // A [FEN] header whose castling rights or side to move do not match the moves makes this
  // null; say the PGN is invalid instead of throwing "cannot read properties of null".
  if(!r)throw bad();
  moves.push({san:r.san,cap:r.captured,from:r.from,to:r.to,color:r.color,uci:r.from+r.to+(r.promotion||'')});fens.push(b.fen())}
 return{fens,moves,hd,meta:{}}}

// chess.js only reads the header block when an empty line ends it; hand-written PGNs and a few
// exporters leave that line out. Nothing else about the text is touched: a file that already has
// the blank line, or that has no header block at all, comes back exactly as it went in.
function blankLineAfterHeaders(txt){
 const lines=txt.split('\n');
 const isHead=l=>/^[ \t]*\[[A-Za-z][^\]]*\][ \t]*\r?$/.test(l);
 let i=0;
 while(i<lines.length&&!lines[i].trim())i++;          // leading blank lines belong to no block
 if(i>=lines.length||!isHead(lines[i]))return txt;    // no header block: leave the text alone
 while(i<lines.length&&isHead(lines[i]))i++;
 if(i>=lines.length||!lines[i].trim())return txt;     // already separated, or nothing follows
 lines.splice(i,0,'');
 return lines.join('\n');
}

export function mat(fen,c){
 const Chess = globalThis.Chess;let s=0;for(const row of new Chess(fen).board())for(const p of row)if(p)s+=VAL[p.type]*(p.color===c?1:-1);return s}

/**
 * Did `color` come out of a move at least `by` points of material down? This is the test the page
 * uses to decide a move was a sacrifice, kept here beside mat() so it can be tested on real
 * positions rather than through a flag passed in by hand.
 */
export const losesMaterial = (beforeFen, afterFen, color, by = 2) => mat(afterFen, color) <= mat(beforeFen, color) - by;
