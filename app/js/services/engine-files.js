// The engine files: the two Stockfish builds, fetched the first time the in-page fallback is
// actually needed, and the worker that runs one of them. Nothing here knows about the app.

export const PRE="var __b=atob(__W),__u=new Uint8Array(__b.length);for(let i=0;i<__b.length;i++)__u[i]=__b.charCodeAt(i);globalThis.fetch=()=>Promise.resolve(new Response(__u,{status:200,headers:{'content-type':'application/wasm'}}));\n";
/* The two Stockfish builds used to sit inline in this page as text blocks: 4MB the browser parsed
 on every start, for an engine that is only needed when the bundled one cannot start. They are
 files now, fetched the first time the fallback is actually used. */
export const SFT = {};
export async function sfText(name){if(!SFT[name]){const r=await fetch('/engine/'+name);if(!r.ok)throw new Error('engine file '+name);SFT[name]=await r.text()}return SFT[name]}
export async function mkURL(kind){
 if(kind==='wasm'){const w=await sfText('sf19-wasm.b64'),j=await sfText('sf19.js');return URL.createObjectURL(new Blob(["var __W='"+w.trim()+"';"+PRE+j],{type:'text/javascript'}))}
 return URL.createObjectURL(new Blob([await sfText('sf10.js')],{type:'text/javascript'}))}
export function spawn(url){return new Promise((ok,no)=>{
 const w=new Worker(url);let fin=false,to,sec=0;
 const end=(f,v)=>{if(fin)return;fin=true;clearInterval(to);w.onerror=null;f(v)};
 to=setInterval(()=>{if(!document.hidden&&++sec>=30){w.terminate();end(no,new Error('timeout'))}},1000);
 w.onerror=e=>{w.terminate();end(no,e)};
 const wait=s=>new Promise(r=>{const h=e=>{if(typeof e.data==='string'&&e.data.includes(s)){w.removeEventListener('message',h);r()}};w.addEventListener('message',h)});
 (async()=>{w.postMessage('uci');await wait('uciok');w.postMessage('setoption name MultiPV value 2');w.postMessage('setoption name Hash value 16');w.postMessage('isready');await wait('readyok');end(ok,w)})().catch(e=>end(no,e))})}
