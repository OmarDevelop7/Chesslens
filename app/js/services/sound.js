// The sounds: the user's own files when they are there, a built-in synth when they are not.
//
// The two settings it reads are handed in by app.js rather than imported, because SET is the one
// object the whole page mutates: importing app.js from here would be a cycle, and copying the
// values would give the page two owners of the same setting.

let settings = { snd: true, vol: 0.7 };

/** Point the sound module at the page's live settings object. */
export function useSettings(s) { settings = s; }

export const SN=['move','capture','castle','check','promote','checkmate','draw','stalemate','correct','wrong'];
export const SBUF={};let AC,NB;
export function actx(){if(!AC){AC=new(window.AudioContext||window.webkitAudioContext)();const n=AC.sampleRate*.3,bf=AC.createBuffer(1,n,AC.sampleRate),d=bf.getChannelData(0);for(let i=0;i<n;i++)d[i]=Math.random()*2-1;NB=bf}if(AC.state==='suspended')AC.resume();return AC}
export function knock(t0,o={}){const{f=180,nf=900,q=1.2,d=.07,g=.5,nd=.045}=o,a=actx(),t=a.currentTime+t0,v=settings.vol;
 const n=a.createBufferSource();n.buffer=NB;const bp=a.createBiquadFilter();bp.type='bandpass';bp.frequency.value=nf;bp.Q.value=q;const ng=a.createGain();ng.gain.setValueAtTime(g*v,t);ng.gain.exponentialRampToValueAtTime(.001,t+nd);n.connect(bp);bp.connect(ng);ng.connect(a.destination);n.start(t);n.stop(t+nd+.02);
 const s=a.createOscillator(),sg=a.createGain();s.type='sine';s.frequency.setValueAtTime(f*1.6,t);s.frequency.exponentialRampToValueAtTime(f,t+.03);sg.gain.setValueAtTime(g*.9*v,t);sg.gain.exponentialRampToValueAtTime(.001,t+d);s.connect(sg);sg.connect(a.destination);s.start(t);s.stop(t+d+.02)}
export function note(t0,f,d,g,type='sine'){const a=actx(),t=a.currentTime+t0,o=a.createOscillator(),gn=a.createGain();o.type=type;o.frequency.value=f;gn.gain.setValueAtTime(.0001,t);gn.gain.exponentialRampToValueAtTime(Math.max(.001,g*settings.vol),t+.015);gn.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(gn);gn.connect(a.destination);o.start(t);o.stop(t+d+.03)}
export const SYN={move:()=>knock(0,{f:190,nf:1100}),capture:()=>{knock(0,{f:150,nf:1500,g:.7,d:.1,nd:.07});knock(.05,{f:230,nf:2000,g:.4,d:.05})},castle:()=>{knock(0,{f:200,nf:1000});knock(.11,{f:170,nf:900,g:.55})},
 check:()=>{knock(0,{f:190,nf:1200,g:.6});note(.05,1175,.22,.12,'triangle')},promote:()=>{knock(0,{f:190,nf:1100});note(.06,660,.12,.1);note(.13,990,.2,.1)},
 checkmate:()=>{knock(0,{f:150,nf:1000,g:.75,d:.18,nd:.08});note(.05,440,.85,.2,'triangle');note(.05,554,.85,.15,'triangle');note(.05,659,.8,.1)},
 draw:()=>{note(0,659,.35,.18);note(.22,523,.5,.18)},stalemate:()=>{note(0,440,.2,.16,'triangle');note(.18,349,.2,.16,'triangle');note(.36,294,.5,.16,'triangle')},
 correct:()=>{note(0,660,.12,.14);note(.1,880,.22,.14)},wrong:()=>note(0,150,.2,.2,'sawtooth')};
export const SAUD={};   // HTMLAudio fallback (used when the page is opened straight from disk: file://)
export function play(n){if(!settings.snd)return;try{const bf=SBUF[n];
 if(bf){const a=actx(),s=a.createBufferSource(),g=a.createGain();s.buffer=bf;g.gain.value=Math.max(.01,settings.vol);s.connect(g);g.connect(a.destination);s.start()}
 else if(SAUD[n]){const a=SAUD[n].cloneNode();a.volume=Math.max(.01,Math.min(1,settings.vol));a.play().catch(()=>{})}
 else SYN[n]()}catch(e){}}
/* A move gets the sound of the move, never the sound of the game ending: a mating move is still a
   piece landing on a square, and the end of the game is a separate event that sndEnd owns. When
   this function played the checkmate sound itself, every mate was heard twice - once here and once
   from the end-of-game call a beat later. */
export function snd(m){if(!m)return;const s=m.san||'';let k=/O-O/.test(s)?'castle':/=/.test(s)?'promote':(m.cap||m.captured)?'capture':'move';if(/\+/.test(s))k='check';play(k)}
/* The end of a game is one event and it gets one sound. The guard is the ended position itself:
   the caller passes an identity for the position it is showing, and a second call for that same
   position is the same event, so it stays silent. Stepping away from the end passes null and clears
   it, so coming back to the end plays again. The timer is only the beat that lets the piece land
   before the chord, not the thing that stops a repeat. */
let ENDAT=null,ENDT=0;
export const sndEnd=(o,at)=>{if(!o){ENDAT=null;return}
 const id=at||(o.w+o.k);if(id===ENDAT)return;ENDAT=id;
 const k=o.k==='mate'?'checkmate':o.k==='stale'?'stalemate':'draw';
 clearTimeout(ENDT);ENDT=setTimeout(()=>{if(ENDAT===id)play(k)},200)};
export const sfx=k=>play(k==='ok'?'correct':k==='bad'?'wrong':k);
/* sound files: put them in the "sounds" folder next to index.html, named exactly like the events (any of .mp3 .wav .ogg .m4a) */
export function probeAudio(n){return new Promise(res=>{const ex=['mp3','wav','ogg','m4a'];let i=0;
 const next=()=>{if(i>=ex.length)return res(null);const a=new Audio();a.preload='auto';a.onloadedmetadata=()=>res(a);a.onerror=()=>{i++;next()};a.src=`sounds/${n}.${ex[i]}`};next()})}
export async function loadSounds(){
 if(location.protocol==='file:'){await Promise.all(SN.map(async n=>{const a=await probeAudio(n);if(a)SAUD[n]=a}));return}
 const get=async f=>{try{const r=await fetch('sounds/'+f);if(!r.ok||/text\/html/.test(r.headers.get('content-type')||''))return null;return await actx().decodeAudioData(await r.arrayBuffer())}catch(e){return null}};
 let list=null;try{const r=await fetch('sounds/index.json');if(r.ok&&/json/.test(r.headers.get('content-type')||''))list=await r.json()}catch(e){}
 await Promise.all(SN.map(async n=>{const files=list?list.filter(f=>f.split('.')[0]===n):['mp3','wav','ogg','m4a'].map(x=>n+'.'+x);
  for(const f of files){const bf=await get(f);if(bf){SBUF[n]=bf;return}}}));
}
