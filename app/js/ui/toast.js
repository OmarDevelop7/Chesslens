// The one-line message at the bottom of the page. It replaces itself, so two toasts in a row do
// not stack: the second cancels the first one's timer.

import { $ } from './dom.js';

export function toast(s){const e=$('#toast');e.textContent=s;e.className='on';clearTimeout(toast.t);toast.t=setTimeout(()=>e.className='',2000)}
