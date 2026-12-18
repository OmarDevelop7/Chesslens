// The one place the page talks to its own server: the token comes from the page the server sent,
// every call is JSON, and a failure keeps the server's own error code and message instead of
// turning into a bare "api 503".

const TOKEN = /** @type {HTMLMetaElement} */ (document.querySelector('meta[name=cl-token]') || {}).content || '';

export async function api(p,o={}){return (await apiRaw(p,o)).json()}

// The same call without reading the body as JSON: the backup is as big as the whole library and is
// read as a stream, so the one response that would not fit in a single JSON.parse gets its own way in.
export async function apiRaw(p,o={}){const r=await fetch(p,{...o,headers:{'content-type':'application/json','x-cl-token':TOKEN,...(o.headers||{})}});if(!r.ok){
 // keep the server's own explanation: a bare "api 503" tells the user nothing
 let c='',m='';try{const j=await r.json();c=j.error||'';m=j.message||''}catch(_){}
 const e=/** @type {Error & {code?: string, status?: number}} */ (new Error(m||('api '+r.status)));e.code=c;e.status=r.status;throw e}return r}
