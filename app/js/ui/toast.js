// The one-line message at the bottom of the page. It replaces itself, so two toasts in a row do
// not stack: the second cancels the first one's timer.

import { $ } from './dom.js';

// A toast lives for two seconds, except where the message is one the reader has to be able to finish
// reading - the warning about an unprotected key is three lines in the settings screen and one line
// here, and one line of it still needs longer than two seconds.
export function toast(s,ms){const e=$('#toast');e.textContent=s;e.className='on';clearTimeout(toast.t);toast.t=setTimeout(()=>e.className='',ms||2000)}
