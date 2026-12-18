// usage: node cl-shot.js plan.json
// plan: {port, data, steps:[{eval|nav|click|tab|theme|lang|wait|shot}]}
const {spawn}=require('child_process');const http=require('http');const fs=require('fs');
const path=require('path'),{execSync}=require('child_process');
// The repo this script lives in, never a hardcoded home path. A capture tool that can silently
// photograph a different checkout is worse than no tool: this one printed nothing and happily
// captured another clone. CL_ROOT still overrides, CL_EXPECT_TIP makes a wrong tip fatal, and the
// tree, its tip and its dirty state are printed before the app starts and on every shot.
const ROOT=path.resolve(process.env.CL_ROOT||path.join(__dirname,'..'));
const EXPECT=process.env.CL_EXPECT_TIP||'';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function treeProof(){
  const git=c=>execSync('git -C '+JSON.stringify(ROOT)+' '+c,{encoding:'utf8'}).trim();
  let tip,dirty;
  try{ tip=git('rev-parse HEAD'); dirty=git('status --porcelain').split('\n').filter(Boolean).length; }
  catch(e){ console.error('shot.js: '+ROOT+' is not a git checkout. Set CL_ROOT to the ChessLens repo.'); process.exit(2); }
  const page=path.join(ROOT,'app','index.html');
  if(!fs.existsSync(page)){ console.error('shot.js: '+ROOT+' has no app/index.html. That is not a ChessLens checkout.'); process.exit(2); }
  const theme=(fs.readFileSync(page,'utf8').match(/data-theme="([a-z]+)"/)||[])[1]||'none';
  if(EXPECT&&!tip.startsWith(EXPECT)){ console.error('shot.js: refusing to capture. HEAD is '+tip.slice(0,7)+', expected '+EXPECT); process.exit(2); }
  console.log('capture tree: '+ROOT);
  console.log('  HEAD '+tip.slice(0,7)+(EXPECT?' (expected '+EXPECT+')':'')+'  dirty files: '+dirty+'  data-theme in app/index.html: '+theme);
  return {tip:tip.slice(0,7),dirty,theme};
}
const TREE=treeProof();
const get=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d))}).on('error',rej));
const PLAN=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const PORT=PLAN.port||9340, DATA=PLAN.data||'/tmp/cl-gd', OUT=PLAN.out||'/tmp/sweep';
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const p=spawn('xvfb-run',['-a','--server-args=-screen 0 1400x1000x24','node_modules/.bin/electron','.','--no-sandbox','--remote-debugging-port='+PORT,'--user-data-dir='+DATA],{cwd:ROOT,stdio:['ignore','pipe','pipe']});
  let log='';p.stdout.on('data',c=>log+=c);p.stderr.on('data',c=>log+=c);
  let tgt=null;
  for(let i=0;i<50;i++){await sleep(500);try{const j=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json/list'));tgt=j.find(t=>t.type==='page'&&/index\.html/.test(t.url));if(tgt)break}catch(e){}}
  if(!tgt){console.log('NO TARGET\n'+log.slice(-400));p.kill('SIGKILL');process.exit(1)}
  const ws=new WebSocket(tgt.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r));
  let idc=1;
  const call=(method,params)=>new Promise(res=>{const id=idc++;const h=e=>{const m=JSON.parse(e.data);if(m.id===id){ws.removeEventListener('message',h);res(m)}};ws.addEventListener('message',h);ws.send(JSON.stringify({id,method,params}))});
  await call('Runtime.enable',{});await call('Page.enable',{});
  const ev=async(expr)=>{const r=await call('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(r.result&&r.result.exceptionDetails)console.log('EX',JSON.stringify(r.result.exceptionDetails.exception&&r.result.exceptionDetails.exception.description||'').slice(0,300));return r.result&&r.result.result&&r.result.result.value};
  const shot=async(name,clip)=>{console.log('shot '+name+' @ '+TREE.tip+' dirty='+TREE.dirty+' theme='+TREE.theme);const prm={format:'png'};if(clip)prm.clip={x:0,y:0,width:clip[0],height:clip[1],scale:1};const s=await call('Page.captureScreenshot',prm);fs.writeFileSync(OUT+'/'+name+'.png',Buffer.from(s.result.data,'base64'));console.log('shot',name)};
  for(let i=0;i<40;i++){const r=await call('Runtime.evaluate',{expression:"typeof setTheme==='function'&&typeof DB!=='undefined'",returnByValue:true});if(r.result&&r.result.result&&r.result.result.value)break;await sleep(250);}
  if(PLAN.win){const w=await call('Browser.getWindowForTarget',{});if(w.result&&w.result.windowId)await call('Browser.setWindowBounds',{windowId:w.result.windowId,bounds:{width:PLAN.win[0],height:PLAN.win[1],windowState:'normal'}});await sleep(1200);}
  if(PLAN.viewport)await call('Emulation.setDeviceMetricsOverride',{width:PLAN.viewport[0],height:PLAN.viewport[1],deviceScaleFactor:1,mobile:false});
  let VP=null;
  for(const st of PLAN.steps){
    if(st.vp){VP=st.vp;await call('Emulation.setDeviceMetricsOverride',{width:st.vp[0],height:st.vp[1],deviceScaleFactor:1,mobile:false});await sleep(500);}
    if(st.theme)await ev(`setTheme('${st.theme}')`);
    if(st.lang)await ev(`document.querySelector('[data-lang="${st.lang}"]').click()`);
    if(st.nav)await ev(`document.querySelector('[data-nav="${st.nav}"]').click()`);
    if(st.click)console.log('click',st.click,await ev(`(()=>{const e=document.querySelector(${JSON.stringify(st.click)});if(!e)return 'none';e.click();return 'ok'})()`));
    if(st.tab)await ev(`document.querySelector('[data-tab="${st.tab}"]').click()`);
    if(st.key){const k=st.key,code=k==='Enter'?'Enter':'Space',kc=k==='Enter'?13:32;
      await call('Input.dispatchKeyEvent',{type:k==='Enter'||st.keyText?'keyDown':'rawKeyDown',key:k,code:code,windowsVirtualKeyCode:kc,nativeVirtualKeyCode:kc,...(k==='Enter'||st.keyText?{text:k==='Enter'?'\r':' '}:{})});
      await sleep(60);
      await call('Input.dispatchKeyEvent',{type:'keyUp',key:k,code:code,windowsVirtualKeyCode:kc,nativeVirtualKeyCode:kc});}
    if(st.eval)console.log('eval',JSON.stringify(await ev(st.eval)).slice(0,8000));
    await sleep(st.wait||500);
    if(st.shot&&st.crop){const r=await ev(`(()=>{const e=document.querySelector(${JSON.stringify(st.crop)});const b=e.parentElement.getBoundingClientRect();return {x:b.x-6,y:b.y-6,w:b.width+12,h:b.height+12}})()`);const q=await call('Page.captureScreenshot',{format:'png',clip:{x:r.x,y:r.y,width:r.w,height:r.h,scale:5}});fs.writeFileSync(OUT+'/'+st.shot+'.png',Buffer.from(q.result.data,'base64'))}else if(st.shot)await shot(st.shot,st.clip||VP);
  }
  ws.close();p.kill('SIGKILL');await sleep(300);process.exit(0);
})();
