// Positions as text and as a grid. Pure functions: no DOM, no app state, so the board editor and
// the game view can both use them and node can test them.

export function fenGrid(fen){const o={};fen.split(' ')[0].split('/').forEach((r,y)=>{let x=0;for(const c of r){if(/\d/.test(c))x+=+c;else{o['abcdefgh'[x]+(8-y)]=(c===c.toUpperCase()?'w':'b')+c.toUpperCase();x++}}});return o}
export function epOk(o,turn,ep){ // the en passant target, kept only while the position still supports it
 if(!ep||!o||!/^[a-h][36]$/.test(ep))return '-';
 const t=turn||'w',r=+ep[1];
 if(t==='w'?r!==6:r!==3)return '-';
 const f=ep[0],rk=t==='w'?'5':'4',back=f+rk,pawn=(t==='w'?'b':'w')+'P',mine=t+'P',i='abcdefgh'.indexOf(f);
 if(o[back]!==pawn)return '-';
 return (o['abcdefgh'[i-1]+rk]===mine||o['abcdefgh'[i+1]+rk]===mine)?ep:'-'}
export function gridFen(o,turn,ep){const s=[];for(let r=8;r>=1;r--){let e=0,row='';for(const f of 'abcdefgh'){const p=o[f+r];if(!p)e++;else{if(e){row+=e;e=0}row+=p[0]==='w'?p[1]:p[1].toLowerCase()}}if(e)row+=e;s.push(row)}
 let c='';if(o.e1==='wK'){if(o.h1==='wR')c+='K';if(o.a1==='wR')c+='Q'}if(o.e8==='bK'){if(o.h8==='bR')c+='k';if(o.a8==='bR')c+='q'}
 return s.join('/')+' '+(turn||'w')+' '+(c||'-')+' '+epOk(o,turn,ep)+' 0 1'}
