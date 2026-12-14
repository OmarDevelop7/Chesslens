// usage: node cl-sweep.js <port> <w0> <w1> <out.json>
const {spawn}=require('child_process');const http=require('http');const fs=require('fs');
const ROOT=process.env.HOME+'/chesslens';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const get=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d))}).on('error',rej));
const PORT=+process.argv[2],W0=+process.argv[3],W1=+process.argv[4],OUTF=process.argv[5];
const PROBE=`(async()=>{
 const raf=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,0))));
 await raf();
 const clipOk=e=>{ if(!e) return 'missing';
  const r=e.getBoundingClientRect();
  if(r.width<1||r.height<1) return 'zero';
  if(r.left<-0.5||r.top<-0.5||r.right>innerWidth+0.5||r.bottom>innerHeight+0.5) return 'viewport['+[r.left,r.top,r.right,r.bottom].map(v=>+v.toFixed(1))+']';
  for(let p=e.parentElement;p&&p!==document.documentElement;p=p.parentElement){
   const cs=getComputedStyle(p),ox=cs.overflowX,oy=cs.overflowY;
   if(ox==='visible'&&oy==='visible')continue;
   const pr=p.getBoundingClientRect(),bl=parseFloat(cs.borderLeftWidth)||0,br=parseFloat(cs.borderRightWidth)||0,bt=parseFloat(cs.borderTopWidth)||0,bb=parseFloat(cs.borderBottomWidth)||0;
   const L=pr.left+bl,R=pr.right-br,T=pr.top+bt,B=pr.bottom-bb;
   if(ox!=='visible'&&(r.left<L-0.5||r.right>R+0.5)) return 'clipX:'+(p.id||p.className)+'['+[r.left,r.right,L,R].map(v=>+v.toFixed(1))+']';
   if(oy!=='visible'&&(r.top<T-0.5||r.bottom>B+0.5)) return 'clipY:'+(p.id||p.className)+'['+[r.top,r.bottom,T,B].map(v=>+v.toFixed(1))+']';
  }
  return '';};
 const g=document.querySelector('#bw1'); if(!g) return 'nogame';
 const d=document.querySelector('#ctl'); if(!d) return 'nodock';
 const dr=d.getBoundingClientRect(),dp=getComputedStyle(d).paddingTop,ds=getComputedStyle(d);
 const padT=parseFloat(dp)||0,padB=parseFloat(ds.paddingBottom)||0;
 let over=0,bclip='',bw=0;
 for(const b of d.querySelectorAll('button')){
  const r=b.getBoundingClientRect();
  over=Math.max(over,+(dr.top+padT-r.top).toFixed(1),+(r.bottom-(dr.bottom-padB)).toFixed(1));
  if(!bclip)bclip=clipOk(b);
  bw=Math.max(bw,r.width);
 }
 return JSON.stringify({rk:clipOk(g.querySelector('.crd-r')),fl:clipOk(g.querySelector('.crd-f')),over,dockH:+dr.height.toFixed(1),btnW:+bw.toFixed(1),bclip,board:+g.getBoundingClientRect().width.toFixed(1),doc:document.documentElement.scrollHeight});
})()`;
(async()=>{
 const SUF=process.argv[6]||'d';
 const p=spawn('xvfb-run',['-a','--server-args=-screen 0 1400x1000x24','node_modules/.bin/electron','.','--no-sandbox','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/cl-g'+SUF],{cwd:ROOT,stdio:['ignore','pipe','pipe']});
 let log='';p.stdout.on('data',c=>log+=c);p.stderr.on('data',c=>log+=c);
 let tgt=null;
 for(let i=0;i<60;i++){await sleep(500);try{const j=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json/list'));tgt=j.find(t=>t.type==='page'&&/index\.html/.test(t.url));if(tgt)break}catch(e){}}
 if(!tgt){console.log('NO TARGET\n'+log.slice(-400));p.kill('SIGKILL');process.exit(1)}
 const ws=new WebSocket(tgt.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r));
 let idc=1;
 const call=(method,params)=>new Promise(res=>{const id=idc++;const h=e=>{const m=JSON.parse(e.data);if(m.id===id){ws.removeEventListener('message',h);res(m)}};ws.addEventListener('message',h);ws.send(JSON.stringify({id,method,params}))});
 await call('Runtime.enable',{});await call('Page.enable',{});
 const ev=async(expr)=>{const r=await call('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});return r.result&&r.result.result&&r.result.result.value};
 for(let i=0;i<40;i++){const r=await ev("typeof setTheme==='function'&&typeof DB!=='undefined'");if(r)break;await sleep(250);}
 const w=await call('Browser.getWindowForTarget',{});if(w.result&&w.result.windowId)await call('Browser.setWindowBounds',{windowId:w.result.windowId,bounds:{width:1200,height:900,windowState:'normal'}});
 await sleep(1000);
 await call('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});await sleep(400);
 // the app boots asynchronously: let it settle, then navigate once and wait for the first
 // card, failing loudly instead of sweeping a game view that never opened.
 await sleep(2500);
 await ev("(()=>{const e=document.querySelector('[data-nav=\"lib\"]');if(e)e.click()})()");
 let opened=false,lastErr='';
 for(let i=0;i<40;i++){
  const r=await ev("(()=>{try{const e=document.querySelector('#v-lib [data-open]');if(!e)return 'noc';e.click();return 'ok'}catch(err){return 'err:'+(err&&err.message)}})()");
  if(r==='ok'){opened=true;break}
  lastErr=String(r);await sleep(250);
 }
 if(!opened){console.log('COULD NOT OPEN A GAME CARD '+lastErr);p.kill('SIGKILL');process.exit(2)}
 let sized=false;
 for(let i=0;i<40;i++){const r=await ev("(()=>{const e=document.querySelector('#bw1');if(!e)return 0;return e.getBoundingClientRect().width>0?1:0})()");if(r){sized=true;break}await sleep(250)}
 if(!sized){console.log('GAME VIEW DID NOT SIZE');p.kill('SIGKILL');process.exit(3)}
 await sleep(600);
 const rows=[],t0=Date.now();
 for(let H=560;H<=900;H+=10){
  for(let W=W0;W<=W1;W+=10){
   await call('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:1,mobile:false});
   // sizeBoard runs from a ResizeObserver, so the board still holds the previous viewport's
   // size for a frame or two. Measure the settled layout, not the resize in flight.
   let prev=-1,stable=0;
   for(let k=0;k<40;k++){
    const st=await ev("(()=>{const e=document.querySelector('#bw1');const c=document.querySelector('.fgCanvas');return JSON.stringify([innerWidth,innerHeight,e?Math.round(e.getBoundingClientRect().width):-1,c?Math.round(c.getBoundingClientRect().width):-1])})()");
    if(st===prev&&st)stable++;else stable=0;
    prev=st; if(stable>=3)break; await sleep(60);
   }
   const v=await ev(PROBE);
   rows.push({w:W,h:H,v});
  }
 }
 const el=Date.now()-t0;
 const bad=rows.filter(r=>{try{const o=JSON.parse(r.v);return o.rk||o.fl||o.over>0.5||o.bclip}catch(e){return true}});
 console.log('sizes',rows.length,'ms',el,'per',(el/rows.length).toFixed(1),'bad',bad.length);
 for(const b of bad.slice(0,25))console.log('BAD',b.w+'x'+b.h,b.v);
 if(bad.length>25)console.log('...more bad',bad.length-25);
 fs.writeFileSync(OUTF,JSON.stringify(rows));
 ws.close();p.kill('SIGKILL');await sleep(200);process.exit(0);
})();
