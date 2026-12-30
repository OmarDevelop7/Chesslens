// ChessLens judgement maths, in one place so it can be tested without a browser.
//
// Nothing here touches the DOM or the app state: every function takes numbers and returns
// numbers. The page imports it, and node's test runner requires it. Keep it that way - a
// dependency on the page would make the numbers untestable again, which is how three scoring
// bugs shipped and had to be fixed by hand.
const CLS={K:0.00368208,EXCELLENT:2,GOOD:5,INACC:10,MISTAKE:15,GREAT_GAP:15,SAC_GAP:20,DECIDED:5,CP_DEAD:100,TIP:10,A:103.1668100711649,B:-0.04354415386753951,C:-3.166924740191411,
 // A miss is not a size of loss, it is a failure to convert: the best move in the position was
 // winning, and the move played left the win behind. WON is what counts as winning for the side
 // to move (three pawns, or any mate), AFTER is what counts as no longer winning (under one
 // pawn). Both are judgement calls, not measurements, and they live here so they change in one place.
 MISS_WON:300, MISS_AFTER:100};
function winPct(cp){const v=Math.max(-1500,Math.min(1500,cp||0));return 50+50*(2/(1+Math.exp(-CLS.K*v))-1)}
const wpf=winPct;
function accPct(before,after){if(after>=before)return 100;const d=before-after;return Math.max(0,Math.min(100,CLS.A*Math.exp(CLS.B*d)+CLS.C+1))}
const accFromDrop=d=>accPct(50,50-d);
// Win probability saturates at the losing end: a player at -8 has 2% left, so nothing
// he does can move the number and every move would score as perfect. Once a side is
// decided, how far the move was from the best move in that position, in centipawns, is
// the only signal left, and it is read on the scale a balanced position would give it.
// Two hundredths of a pawn of difference in a decided position is search noise, so the
// first CP_DEAD centipawns are ignored and only the rest counts as a loss.
// Mate is stored as 10000 - distance, so mate in 3 and mate in 8 differ by five
// centipawns and throwing a mate away would cost nothing; cpEq spreads mate scores out
// so every move of distance is worth 25 and any mate beats any ordinary score.
function cpEq(cp){const a=Math.abs(cp||0);if(a<9000)return cp||0;const d=Math.max(1,1e4-a);return Math.sign(cp)*(1500+Math.max(0,40-d)*25)}
// The score two moves are ranked against each other on, rather than against a win% curve.
// Ordinary scores are clamped to the same ±1500 the win% curve reads, so a position already won
// by twenty pawns cannot outrank a real swing by raw arithmetic, and a mate is spread by cpEq so
// that any mate beats any centipawn score in both directions.
function cpRank(cp){const c=cp||0;return Math.abs(c)>=9000?cpEq(c):Math.max(-1500,Math.min(1500,c))}
// Did the engine actually answer for this position? The UCI side of the app hands back
// [{cp:0, pv:[]}] when a search produced no line at all (an engine that died mid-search, a stop,
// a position it refused). That is a placeholder, not an evaluation: read as a real 0.00 it put a
// won position at exactly 50%, and the next number - a real one - became a loss of thirty points
// on a move that lost nothing. Nothing may be judged on a position we have no line for.
function hasLine(ev){return !!(ev && ev[0] && ev[0].pv && ev[0].pv.length)}
// One move the analysis could not judge: no verdict, no loss, no accuracy. 'none' is deliberately
// not one of the nine verdicts, so a tally built from them cannot count it, and an accuracy built
// from them cannot be dragged down by it.
function unjudged(best,m){return{k:'none',loss:0,acc:null,forced:false,exempt:'unknown',best:best||null,m}}
function lossPct(wBefore,wAfter,cpBest,cpPlayed){
 const drop=Math.max(0,wBefore-wAfter);
 if(cpPlayed!=null&&cpPlayed<=-9000&&!(cpBest<=-9000))return Math.max(drop,60);   // walked into mate where the best move did not
 if(wBefore>CLS.DECIDED)return drop;   // only the losing end saturates; giving material back while winning is not an error
 const cpLoss=Math.max(0,cpEq(cpBest)-cpEq(cpPlayed));
 return Math.max(drop,50-winPct(-Math.max(0,cpLoss-CLS.CP_DEAD)));
}
// One move's verdict. Everything is in the mover's point of view.
//  - a forced move (the only legal one) is never an error: there was no choice to get wrong.
//  - a move that sits within 2 win% of another available move is not an error either,
//    because the engine's own second choice would have scored the same.
//  - a recapture of the piece that just took is capped at "good" unless it really loses.
//  - "great" needs the move to be the only one that holds the position.
//  - "brilliant" needs a real sacrifice that the opponent can accept, still good for the mover.
/**
 * What one move was: its verdict, how much win% it gave away, and the accuracy it earned.
 * @typedef {{k:string, loss:number, acc:number, forced:boolean, exempt:string}} Verdict
 */
/** @returns {Verdict} */
function judgeOne(o){
 const drop=o.uci===o.best?0:lossPct(o.wBefore,o.wAfter,o.cpBest,o.cpPlayed);
 if(o.forced||o.legalCount===1)return{k:'best',loss:0,acc:100,forced:true,exempt:'forced'};
 const alts=o.alts||[],rank=alts.findIndex(a=>a&&a.uci===o.uci);
 const gap=alts[1]?Math.max(0,alts[0].w-alts[1].w):0;
 let k,loss=drop,exempt='';
 if(o.uci===o.best){
  k='best';
  if(o.wBefore<92&&gap>=CLS.GREAT_GAP)k='great';
  if(o.sacrifice&&o.wBefore<88&&o.wAfter>=45&&gap>=CLS.SAC_GAP)k='brilliant';
 }else if(drop<CLS.EXCELLENT)k='excellent';
 else if(drop<CLS.GOOD)k='good';
 else if(drop<CLS.INACC)k='inacc';
 else if(drop<CLS.MISTAKE)k='mistake';
 else k='blunder';
 // A win that was there and was not taken. The engine's best move was winning for the mover and
 // the move played dropped out of winning: that is a miss whatever the size of the drop, and it
 // is read from the two numbers the analysis already has, so it costs no extra search.
 if(o.cpBest!=null&&o.cpPlayed!=null&&cpRank(o.cpBest)>=CLS.MISS_WON&&cpRank(o.cpPlayed)<CLS.MISS_AFTER
    &&k!=='best'&&k!=='great'&&k!=='brilliant'){k='miss'}
 // The move that turns a playable position into a lost one is a mistake at minimum,
 // whatever the arithmetic says: once a side is lost the win% has almost no room left
 // to fall, and a game that was level and is now lost must never read as a clean move.
 if(o.wBefore>=CLS.TIP&&o.wAfter<CLS.DECIDED&&k!=='best'&&k!=='great'&&k!=='brilliant'){
  if(k==='excellent'||k==='good'||k==='inacc')k='mistake';loss=Math.max(loss,CLS.INACC);exempt=exempt||'tipped'}
 // The engine's top two moves were equivalent, and this was one of them: no real loss.
 // Not in a decided position, where every move is within two win% of every other one
 // because there is nothing left of the number to differ over.
 if(rank>=0&&rank<=1&&gap<CLS.EXCELLENT&&o.wBefore>CLS.DECIDED&&k!=='best'&&k!=='great'&&k!=='brilliant'){k='excellent';exempt='equal-alternatives'}
 // Taking back the piece that just captured is not a decision, unless it loses the game.
 if(o.isRecapture&&k!=='best'&&k!=='great'&&k!=='brilliant'&&loss<CLS.MISTAKE){k=loss<CLS.GOOD?'excellent':'good';exempt='recapture'}
 return{k,loss,acc:accFromDrop(loss),forced:false,exempt}
}
/**
 * One row of the move list: the verdict for a move the analysis could judge, and the refusal for a
 * move it could not. `known` says the engine answered for the position at all; `ac` is the played
 * move's own score, null when the analysis never found one. Nothing is judged on a number that does
 * not exist: the placeholder the protocol returns for "no line" is a 0.00 that would read as a real
 * evaluation and turn a won position into a thirty-point loss on a quiet move.
 * @param {any} o
 * @returns {{k:string,loss:number,acc:number|null,forced:boolean,exempt:string,best:string|null,m:any}}
 */
function judgeRow(o){
 if(!o.known||o.ac==null)return unjudged(o.known?o.best:null,o.m);
 const j=judgeOne({uci:o.m.uci,best:o.best,alts:o.alts,legalCount:o.legalCount,isRecapture:o.isRecapture,
  sacrifice:o.sacrifice,wBefore:o.wBefore,wAfter:o.wAfter,cpBest:o.cpBest,cpPlayed:o.cpPlayed});
 return{k:j.k,loss:j.loss,acc:j.acc,forced:j.forced,exempt:j.exempt,best:o.best,m:o.m};
}
// Game accuracy, the way lila does it: weight each move by how volatile the
// position was around it (a quiet game should not be scored as if every move
// were critical), then average the weighted mean with the harmonic mean so one
// disaster cannot be hidden by fifty easy moves.
/** @returns {{w:number|null,b:number|null}} a side with nothing judged has no accuracy, not a zero */
function gameAccuracy(winW,rows){
 // A game too short to measure has no accuracy, and 100 is the one number it must not be: the
 // volatility window needs two moves before it means anything, and a one-move game was told it had
 // played both sides perfectly. null travels to the store as null and the card says it does not know.
 const n=winW.length;if(n<3||!rows||!rows.length)return{w:null,b:null};
 const sd=a=>{const m=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((s,v)=>s+(v-m)*(v-m),0)/a.length)};
 const sq=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const size=Math.max(2,Math.min(8,Math.floor((n-1)/10)));
 // One weight per move, taken from the window centred on that move and clamped at the ends.
 // The old version padded the opening window in size-2 times, which shifted every weight
 // against the move it belonged to and mis-scored the whole game.
 const weights=[];
 for(let i=0;i<n;i++){
  const lo=Math.max(0,Math.min(i-Math.floor(size/2),n-size));
  const w=winW.slice(lo,lo+size);
  weights.push(w.length===size?sq(sd(w),0.5,12):null);
 }
 const acc={w:[],b:[]};
 // A move with no accuracy was never judged (see unjudged): it is left out entirely rather than
 // counted as a zero, which would read as the worst move in the game.
 rows.forEach((r,i)=>{const w=weights[i];if(w==null||r.acc==null)return;acc[r.m.color].push([r.acc,w])});
 const out=/** @type {{w:number|null,b:number|null}} */ ({});
 for(const c of ['w','b']){
  const a=acc[c];
  // A side with nothing judged has no accuracy, and 0 is the one number it must not be: this file
  // refuses to judge a position it has no line for, and a 0 here reads as the worst game ever
  // played. null travels to the store as null and the card says it does not know.
  if(!a.length){out[c]=null;continue}
  const sw=a.reduce((s,x)=>s+x[1],0);
  const weighted=sw?a.reduce((s,x)=>s+x[0]*x[1],0)/sw:0;
  const pos=a.filter(x=>x[0]>0);
  const harmonic=pos.length?pos.length/pos.reduce((s,x)=>s+1/x[0],0):0;
  out[c]=(weighted+harmonic)/2;
 }
 return out;
}

export { CLS, winPct, wpf, accPct, accFromDrop, cpEq, cpRank, hasLine, unjudged, lossPct, judgeOne, judgeRow, gameAccuracy };
